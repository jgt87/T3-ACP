import manifest from "./package.json" with { type: "json" };
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

export async function connect(s, servers = []) {
  s.external = new Map();
  s.clients = [];
  for (const server of servers) {
    const client = new Client({ name: "t3-acp", version: manifest.version });
    try {
      const pairs = (items) =>
        Object.fromEntries(
          (items ?? []).map(({ name, value }) => [name, value]),
        );
      const headers = pairs(server.headers);
      const transport =
        server.type === "http"
          ? new StreamableHTTPClientTransport(new URL(server.url), {
              requestInit: { headers },
            })
          : server.type === "sse"
            ? new SSEClientTransport(new URL(server.url), {
                requestInit: { headers },
                eventSourceInit: {
                  fetch: (url, init) =>
                    fetch(url, {
                      ...init,
                      headers: { ...init?.headers, ...headers },
                    }),
                },
              })
            : new StdioClientTransport({
                command: server.command,
                args: server.args,
                env: pairs(server.env),
                cwd: s.cwd,
                stderr: "ignore",
              });
      await client.connect(transport, { timeout: 8000 });
      s.clients.push(client);
      if (!client.getServerCapabilities()?.tools) continue;
      let cursor;
      do {
        const page = await client.listTools({ cursor }, { timeout: 8000 });
        for (const tool of page.tools) {
          const name = (
            "mcp_" +
            s.external.size +
            "_" +
            server.name +
            "_" +
            tool.name
          )
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .slice(0, 64);
          s.external.set(name, {
            client,
            remote: tool.name,
            server: server.name,
            definition: {
              type: "function",
              function: {
                name,
                description: tool.description || tool.name,
                parameters: tool.inputSchema,
              },
            },
          });
        }
        cursor = page.nextCursor;
      } while (cursor && s.external.size < 120);
    } catch {
      await client.close().catch(() => {});
      console.error("MCP unavailable:", server.name);
    }
  }
}
export async function disconnect(s) {
  await Promise.all(s.clients.map((c) => c.close().catch(() => {})));
}
export async function invoke(s, call, conn, send, signal) {
  const tool = s.external.get(call.function.name);
  const input = JSON.parse(call.function.arguments);
  const info = {
    toolCallId: call.id,
    title: tool.server + " / " + tool.remote,
    kind: "other",
    status: "pending",
    rawInput: input,
  };
  await send({ sessionUpdate: "tool_call", ...info });
  let result,
    status = "failed";
  try {
    const { outcome } = await conn.requestPermission({
      sessionId: s.id,
      toolCall: info,
      options: [
        { optionId: "yes", name: "Allow once", kind: "allow_once" },
        { optionId: "no", name: "Reject", kind: "reject_once" },
      ],
    });
    if (outcome.outcome !== "selected" || outcome.optionId !== "yes")
      throw Error("MCP permission denied. Do not retry.");
    signal.throwIfAborted();
    const response = await tool.client.callTool(
      { name: tool.remote, arguments: input },
      undefined,
      { signal, timeout: 60000 },
    );
    result = JSON.stringify(
      response.structuredContent ?? response.content,
    ).slice(0, 40000);
    if (!response.isError) status = "completed";
  } catch (e) {
    result = e.message;
  }
  await send({
    sessionUpdate: "tool_call_update",
    toolCallId: call.id,
    status,
    content: [{ type: "content", content: { type: "text", text: result } }],
  });
  return result;
}
