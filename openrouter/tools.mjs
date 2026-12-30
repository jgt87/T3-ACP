import {
  resolve,
  instructions,
  gitInfo,
  search,
  windows,
  restricted,
} from "./workspace.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
const definitions = {
  edit: [
    "Replace exactly one nonempty literal match.",
    "edit",
    ["path", "before", "after"],
  ],
  git: ["Show status, diff or staged summary.", "read", ["action"]],
  search: ["Literal ripgrep search.", "search", ["query"]],
  list: [
    "List a directory relative to the workspace. Use . for root.",
    "search",
    ["path"],
  ],
  read: ["Read a UTF-8 workspace file.", "read", ["path"]],
  write: [
    "Create or replace a UTF-8 file with its full content. Parent directory must exist.",
    "edit",
    ["path", "content"],
  ],
  shell: [
    windows ? "Run a PowerShell command" : "Run a POSIX shell command",
    "execute",
    ["command"],
  ],
};
export const tools = Object.entries(definitions).map(
  ([name, [description, , required]]) => ({
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: Object.fromEntries(
          required.map((k) => [k, { type: "string" }]),
        ),
        required,
        additionalProperties: false,
      },
    },
  }),
);
export async function execute(s, call, conn, send, signal) {
  const { name, arguments: args } = call.function;
  const toolCallId = call.id;
  let started = false;
  try {
    if (!Object.hasOwn(definitions, name)) throw Error("Unknown tool");
    const input = JSON.parse(args);
    const [, kind, keys] = definitions[name];
    if (keys.some((k) => typeof input[k] !== "string"))
      throw Error("Invalid arguments");
    const shell = name === "shell",
      edit = name === "write" || name === "edit";
    const file =
      shell || name === "git" || name === "search"
        ? null
        : await resolve(s.cwd, input.path, name === "write");
    const old =
      edit && file.exists ? await fs.readFile(file.target, "utf8") : null;
    if (name === "edit") {
      const index = old.indexOf(input.before);
      if (
        !input.before ||
        index < 0 ||
        old.indexOf(input.before, index + 1) >= 0
      )
        throw Error("Expected one exact match");
      input.content =
        old.slice(0, index) +
        input.after +
        old.slice(index + input.before.length);
    }
    if (edit && Buffer.byteLength(input.content) > 1048576)
      throw Error("File exceeds 1 MiB");
    const info = {
      toolCallId,
      title:
        name +
        " " +
        (input.command ?? input.path ?? input.query ?? input.action),
      kind,
      status: "pending",
      rawInput: input,
      ...(file ? { locations: [{ path: file.target }] } : {}),
      ...(edit
        ? {
            content: [
              {
                type: "diff",
                path: file.target,
                oldText: old,
                newText: input.content,
              },
            ],
          }
        : {}),
    };
    await send({ sessionUpdate: "tool_call", ...info });
    started = true;
    if (shell || edit) {
      const { outcome } = await conn.requestPermission({
        sessionId: s.id,
        toolCall: info,
        options: [
          { optionId: "yes", name: "Allow once", kind: "allow_once" },
          { optionId: "no", name: "Reject", kind: "reject_once" },
        ],
      });
      if (outcome.outcome !== "selected" || outcome.optionId !== "yes")
        throw Error("Permission denied. Do not retry.");
    }
    signal.throwIfAborted();
    let result;
    if (name === "git") result = await gitInfo(s.cwd, input.action, signal);
    else if (name === "search")
      result = await search(s.cwd, input.query, signal);
    else if (shell) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) =>
          /^(path|home|lang|systemroot|windir|comspec|pathext|temp|tmp|userprofile|appdata|localappdata|programfiles|homedrive|homepath|os)$/i.test(
            k,
          ),
        ),
      );
      const { stdout, stderr } = await run(
        windows
          ? path.join(process.env.ProgramFiles, "PowerShell", "7", "pwsh.exe")
          : "/bin/sh",
        windows
          ? [
              "-NoProfile",
              "-NonInteractive",
              "-Command",
              '$ErrorActionPreference="Stop"; ' + input.command,
            ]
          : ["-c", input.command],
        {
          cwd: s.cwd,
          env,
          signal,
          timeout: 60000,
          windowsHide: true,
          maxBuffer: 1048576,
        },
      );
      result = stdout + stderr;
    } else if (edit) {
      const check = await resolve(s.cwd, input.path, true);
      if (
        check.exists !== file.exists ||
        (check.exists && (await fs.readFile(file.target, "utf8")) !== old)
      )
        throw Error("File changed during approval");
      await fs.writeFile(file.target, input.content, {
        flag: file.exists ? "w" : "wx",
      });
      result = "Saved " + input.path;
    } else if (name === "list")
      result = (await fs.readdir(file.target))
        .filter((n) => !restricted.test(n))
        .join("\n");
    else {
      const notes =
        path.dirname(input.path) !== "."
          ? await instructions(s.cwd, input.path)
          : "";
      result =
        (await fs.readFile(file.target, "utf8")) +
        (notes ? "\nApplicable instructions:\n" + notes : "");
    }
    return await finish(result || "(empty)", "completed");
  } catch (e) {
    return await finish("Error: " + e.message, "failed");
  }
  async function finish(text, status) {
    const value =
      text.length > 40000 ? text.slice(0, 40000) + "\n[truncated]" : text;
    if (started)
      await send({
        sessionUpdate: "tool_call_update",
        toolCallId,
        status,
        content: [{ type: "content", content: { type: "text", text: value } }],
      });
    return value;
  }
}
