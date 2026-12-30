import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
const definitions = {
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
    "Run a noninteractive PowerShell command from the workspace.",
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
function inside(root, target) {
  const rel = path.relative(root, target);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
    throw Error("Outside workspace");
}
async function resolve(root, name, create) {
  if (!name || name.includes(":") || path.isAbsolute(name))
    throw Error("Expected relative workspace path");
  const target = path.resolve(root, name);
  inside(root, target);
  const parent =
    target === root ? root : await fs.realpath(path.dirname(target));
  inside(root, parent);
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink() || (stat.nlink > 1 && stat.isFile()))
      throw Error("Links are unsupported");
    inside(root, await fs.realpath(target));
    if (!stat.isDirectory() && !stat.isFile()) throw Error("Invalid file type");
    if (stat.isFile() && stat.size > 1024 * 1024)
      throw Error("File exceeds 1 MiB");
    return { target, exists: true };
  } catch (e) {
    if (create && e.code === "ENOENT") return { target, exists: false };
    throw e;
  }
}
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
      edit = name === "write";
    const file = shell ? null : await resolve(s.cwd, input.path, edit);
    const old =
      edit && file.exists ? await fs.readFile(file.target, "utf8") : null;
    const info = {
      toolCallId,
      title: name + " " + (shell ? input.command : input.path),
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
    if (shell) {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([k]) =>
          /^(path|systemroot|windir|comspec|pathext|temp|tmp|userprofile|appdata|localappdata|programfiles|homedrive|homepath|os)$/i.test(
            k,
          ),
        ),
      );
      const { stdout, stderr } = await run(
        path.join(process.env.ProgramFiles, "PowerShell", "7", "pwsh.exe"),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          '$ErrorActionPreference="Stop"; ' + input.command,
        ],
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
      result = (await fs.readdir(file.target)).join("\n");
    else result = await fs.readFile(file.target, "utf8");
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
