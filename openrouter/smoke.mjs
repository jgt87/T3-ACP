import manifest from "./package.json" with { type: "json" };
import { settings, vibeId } from "../vibe.mjs";
import * as acp from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const vibe = process.argv.includes("--vibe");
const executable = vibe
  ? JSON.parse(await readFile(settings, "utf8")).providerInstances[vibeId]
      .config.commandPath
  : process.env.ACP_BINARY || process.execPath;
const cwd = await mkdtemp(path.join(os.tmpdir(), "acp-test-"));
const edit = process.argv.includes("--edit");
const marker = crypto.randomUUID();
if (edit) await writeFile(path.join(cwd, "input.txt"), marker);
const free = process.argv.includes("--free-only");
const proc = spawn(
  executable,
  [
    ...(vibe || process.env.ACP_BINARY
      ? []
      : [fileURLToPath(new URL("agent.mjs", import.meta.url))]),
    ...(free ? ["--free-only"] : []),
  ],
  { cwd, windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
);
const timer = setTimeout(() => proc.kill(), 90000);
let output = "";
const client = new acp.ClientSideConnection(
  () => ({
    async requestPermission({ toolCall }) {
      if (
        edit &&
        toolCall.kind === "edit" &&
        toolCall.rawInput.path === "output.txt" &&
        toolCall.rawInput.content.trim() === marker
      )
        return { outcome: { outcome: "selected", optionId: "yes" } };
      return { outcome: { outcome: "cancelled" } };
    },
    async sessionUpdate({ update }) {
      if (
        update.sessionUpdate === "agent_thought_chunk" &&
        update.content.text?.startsWith("Auto selected ")
      )
        console.log(update.content.text.trim());
      if (update.sessionUpdate === "agent_message_chunk")
        output += update.content.text;
    },
  }),
  acp.ndJsonStream(Writable.toWeb(proc.stdin), Readable.toWeb(proc.stdout)),
);
try {
  const init = await client.initialize({
    protocolVersion: 1,
    clientCapabilities: {},
  });
  console.log(init.agentInfo?.name, init.protocolVersion);
  if (
    !vibe &&
    (!init.agentCapabilities.mcpCapabilities?.http ||
      !init.agentCapabilities.mcpCapabilities?.sse)
  )
    throw Error("Missing HTTP/SSE MCP capabilities");
  if (
    !vibe &&
    (init.agentInfo?.version !== manifest.version ||
      init.agentInfo?.title !== (free ? "OpenRouter Free" : "OpenRouter"))
  )
    throw Error("Unexpected agent version or provider mode");
  const s = await client.newSession({ cwd, mcpServers: [] });
  const model = s.configOptions?.find((o) => o.category === "model");
  console.log(
    "models",
    model?.options.length ?? s.models?.availableModels.length,
    "default",
    model?.currentValue ?? s.models?.currentModelId,
  );
  if (!vibe) {
    if (!model?.options.length) throw Error("Missing catalog");
    if (model.options.some((m) => m.value === "t3-auto:free") !== free)
      throw Error("Unexpected Auto mode availability");
    const paid = model.options.filter((m) =>
      ["t3-auto:popular", "t3-auto:cheapest", "t3-auto:value"].includes(
        m.value,
      ),
    );
    if (free && paid.length) throw Error("Paid profiles exposed in free mode");
    if (free && model.options.some((m) => !m.value.endsWith(":free")))
      throw Error("Nonfree option leaked");
    const value = process.env.SMOKE_MODEL ?? model.currentValue;
    await client.setSessionConfigOption({
      sessionId: s.sessionId,
      configId: model.id,
      value,
    });
    await client.setSessionConfigOption({
      sessionId: s.sessionId,
      configId: "effort",
      value: "auto",
    });
    const listed = await client.listSessions({
      cwd: await (await import("node:fs/promises")).realpath(cwd),
    });
    if (!listed.sessions.some((row) => row.sessionId === s.sessionId))
      throw Error("Missing saved session");
    const restored = await client.loadSession({
      sessionId: s.sessionId,
      cwd,
      mcpServers: [],
    });
    if (
      restored.configOptions.find((o) => o.id === "model").currentValue !==
      value
    )
      throw Error("Model was not restored");
    if (process.argv.includes("--live")) {
      if (!value.endsWith(":free")) throw Error("Free model required");
      const r = await client.prompt({
        sessionId: s.sessionId,
        prompt: [
          {
            type: "text",
            text: edit
              ? "Use read to get input.txt and write to copy its exact text into output.txt. Then reply ACP_OK. No shell."
              : "Reply with just ACP_OK. Do not call tools.",
          },
        ],
      });
      console.log(r.stopReason, r.usage, output.slice(0, 100));
      if (
        edit &&
        (await readFile(path.join(cwd, "output.txt"), "utf8")).trim() !== marker
      )
        throw Error("Wrong file content");
      if (!output.includes("ACP_OK")) throw Error("Unexpected answer");
    }
  }
} finally {
  clearTimeout(timer);
  proc.stdin.end();
  setTimeout(() => proc.kill(), 1500).unref();
  await rm(cwd, { recursive: true, force: true, maxRetries: 10 }).catch(
    () => {},
  );
}
