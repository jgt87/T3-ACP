import { profilesFor, rank, route } from "./auto.mjs";
import { promptError } from "./errors.mjs";
import manifest from "./package.json" with { type: "json" };
import { makeCatalog, modelOption } from "./catalog.mjs";
import * as acp from "@agentclientprotocol/sdk";
import { Readable, Writable } from "node:stream";
import { realpath } from "node:fs/promises";
import OpenAI from "openai";
import { tools, execute } from "./tools.mjs";
import {
  freeOnly,
  save,
  restore,
  listSessions,
  system,
  compact,
} from "./state.mjs";
import { connect, disconnect, invoke } from "./mcp.mjs";
import {
  baseURL,
  key,
  login,
  credits,
  filtered,
  content as promptContent,
  requestFor,
} from "./router.mjs";
let apiKey;
const sessions = new Map();
const models = makeCatalog();
function isAuto(list, id) {
  return profilesFor(list, freeOnly).some((p) => p.value === id);
}
function options(s) {
  return [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: s.model,
      options: [
        ...profilesFor(s.list, freeOnly).map(
          ({ value, name, description }) => ({ value, name, description }),
        ),
        ...s.list.map(modelOption),
      ],
    },
    {
      id: "effort",
      name: "Reasoning",
      category: "thought_level",
      type: "select",
      currentValue: s.effort || "auto",
      options: ["auto", "low", "medium", "high"].map((value) => ({
        value,
        name: value,
      })),
    },
  ];
}
function agent(conn) {
  return {
    async initialize() {
      return {
        protocolVersion: acp.PROTOCOL_VERSION,
        agentInfo: {
          name: "openrouter-acp",
          version: manifest.version,
          title: freeOnly ? "OpenRouter Free" : "OpenRouter",
        },
        agentCapabilities: {
          loadSession: true,
          mcpCapabilities: { http: true, sse: true },
          sessionCapabilities: { list: {} },
          promptCapabilities: { embeddedContext: true, image: true },
        },
        authMethods: [
          {
            id: "openrouter",
            type: "terminal",
            name: "Sign in with OpenRouter API key",
            args: ["--login"],
          },
        ],
      };
    },
    listSessions,
    async authenticate() {
      apiKey = await key();
      if (!apiKey) throw Error("Run --login or set OPENROUTER_API_KEY");
      return {};
    },
    async loadSession({ sessionId, cwd, mcpServers }) {
      if (!apiKey) throw acp.RequestError.authRequired();
      const s = await restore(sessionId, await realpath(cwd));
      s.list = filtered(await models());
      if (
        !freeOnly &&
        s.model === "openrouter/free" &&
        !process.env.OPENROUTER_VENDORS &&
        !process.env.OPENROUTER_CAPABILITIES &&
        !process.env.OPENROUTER_MAX_PRICE &&
        !s.list.some((m) => m.id === s.model)
      )
        s.list = [...s.list, { id: s.model }];
      if (!isAuto(s.list, s.model) && !s.list.some((m) => m.id === s.model))
        throw Error("Saved model unavailable or filtered out");
      if (sessions.get(s.id)?.controller) throw Error("Busy session");
      if (sessions.has(s.id)) await disconnect(sessions.get(s.id));
      await connect(s, mcpServers);
      sessions.set(s.id, s);
      for (const m of s.messages) {
        if (!["assistant", "user"].includes(m.role) || !m.content) continue;
        const parts =
          typeof m.content === "string"
            ? [{ type: "text", text: m.content }]
            : m.content;
        for (const part of parts)
          if (part.type === "text")
            await conn.sessionUpdate({
              sessionId,
              update: {
                sessionUpdate:
                  m.role === "user"
                    ? "user_message_chunk"
                    : "agent_message_chunk",
                content: part,
              },
            });
      }
      return { configOptions: options(s) };
    },
    async newSession({ cwd, mcpServers }) {
      if (!apiKey)
        throw acp.RequestError.authRequired(
          undefined,
          "Set OPENROUTER_API_KEY or run --login",
        );
      const list = filtered(await models());
      const model = isAuto(list, process.env.OPENROUTER_MODEL)
        ? process.env.OPENROUTER_MODEL
        : ([
            process.env.OPENROUTER_MODEL,
            "nvidia/nemotron-3.5-lightning:free",
            "google/gemma-4-31b-it:free",
          ].find((id) => list.some((m) => m.id === id)) ??
          list.find((m) => m.id.endsWith(":free"))?.id ??
          list.find(
            (m) =>
              Number(m.pricing?.prompt) === 0 &&
              Number(m.pricing?.completion) === 0,
          )?.id ??
          (freeOnly ||
          process.env.OPENROUTER_VENDORS ||
          process.env.OPENROUTER_CAPABILITIES ||
          process.env.OPENROUTER_MAX_PRICE
            ? list[0].id
            : "openrouter/free"));
      const s = {
        id: crypto.randomUUID(),
        cwd: await realpath(cwd),
        list:
          isAuto(list, model) || list.some((m) => m.id === model)
            ? list
            : [...list, { id: model }],
        model,
        cost: 0,
        effort: "auto",
        messages: [await system(await realpath(cwd))],
      };
      await connect(s, mcpServers);
      sessions.set(s.id, s);
      return { sessionId: s.id, configOptions: options(s) };
    },
    async setSessionConfigOption({ sessionId, configId, value }) {
      const s = sessions.get(sessionId);
      if (
        s &&
        !s.controller &&
        configId === "effort" &&
        ["auto", "low", "medium", "high"].includes(value)
      ) {
        s.effort = value;
        await save(s);
        return { configOptions: options(s) };
      }
      if (
        !s ||
        s.controller ||
        configId !== "model" ||
        (!isAuto(s.list, value) && !s.list.some((m) => m.id === value))
      )
        throw Error("Unavailable model or busy session");
      if (s.model !== value) delete s.lastModel;
      s.model = value;
      await save(s);
      return { configOptions: options(s) };
    },
    async cancel({ sessionId }) {
      sessions.get(sessionId)?.controller?.abort();
    },
    async prompt({ sessionId, prompt }) {
      const s = sessions.get(sessionId);
      if (!s || s.controller) throw Error("Unknown or busy session");
      const send = (update) => conn.sessionUpdate({ sessionId, update });
      const chunk = (sessionUpdate, text) =>
        send({ sessionUpdate, content: { type: "text", text } });
      const user = promptContent(prompt);
      if (["/credits", "/usage", "credits", "usage"].includes(user)) {
        await chunk(
          "agent_message_chunk",
          user.endsWith("credits")
            ? await credits(apiKey)
            : "Session spend: $" +
                s.cost.toFixed(6) +
                (isAuto(s.list, s.model) && s.lastModel
                  ? "\nLast Auto model: " + s.lastModel
                  : ""),
        );
        return { stopReason: "end_turn" };
      }
      const controller = (s.controller = new AbortController());
      const { signal } = controller;
      const client = new OpenAI({
        apiKey,
        baseURL,
        maxRetries: isAuto(s.list, s.model) ? 0 : 2,
        timeout: 120000,
      });
      const messages = structuredClone(s.messages);
      messages.push({ role: "user", content: user });
      const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
      const automatic = isAuto(s.list, s.model);
      let active = s.model;
      try {
        const ranked = automatic
          ? await rank(
              filtered(await models()),
              messages,
              s.effort,
              signal,
              undefined,
              s.model,
            )
          : [];
        let chosen;
        for (let step = 0; step < 24; step++) {
          const model = automatic
            ? (chosen ?? ranked[0])
            : s.list.find((m) => m.id === s.model);
          if (!automatic) compact(messages, model?.context_length);
          const available = [
            ...tools,
            ...Array.from(s.external.values(), (v) => v.definition),
          ].slice(0, 128);
          const stream = automatic
            ? route(
                chosen ? [chosen] : ranked,
                (candidate) => {
                  active = candidate.id;
                  compact(messages, candidate.context_length);
                  const body = requestFor(
                    { ...s, model: active, list: ranked },
                    messages,
                    available,
                    { ...process.env, OPENROUTER_FALLBACKS: "" },
                    freeOnly,
                  );
                  return client.chat.completions.create(body, { signal });
                },
                async (candidate) => {
                  if (!chosen)
                    await chunk(
                      "agent_thought_chunk",
                      "Auto selected " + candidate.id + "\n",
                    );
                  chosen = candidate;
                  s.lastModel = candidate.id;
                },
                signal,
              )
            : await client.chat.completions.create(
                requestFor(s, messages, available),
                { signal },
              );
          let reported = false;
          let content = "",
            finish;
          const calls = [],
            details = [];
          for await (const part of stream) {
            if (part.error) throw promptError(part.error, s.model);
            const u = part.usage;
            if (u) {
              reported = true;
              usage.inputTokens += u.prompt_tokens || 0;
              usage.outputTokens += u.completion_tokens || 0;
              usage.totalTokens += u.total_tokens || 0;
              if (process.env.OPENROUTER_SESSION_USD && u.cost == null)
                throw Error("No reported cost. Stopping budgeted session.");
              s.cost += Number(u.cost) || 0;
              await save(s);
              const size = (chosen ?? model)?.context_length;
              if (size)
                await send({
                  sessionUpdate: "usage_update",
                  size,
                  used: u.total_tokens || 0,
                  cost: { amount: s.cost, currency: "USD" },
                });
            }
            const choice = part.choices[0];
            if (!choice) continue;
            finish = choice.finish_reason ?? finish;
            const d = choice.delta;
            if (d.reasoning) await chunk("agent_thought_chunk", d.reasoning);
            if (d.reasoning_details) details.push(...d.reasoning_details);
            if (d.content) {
              content += d.content;
              await chunk("agent_message_chunk", d.content);
            }
            for (const item of d.tool_calls ?? []) {
              const call = (calls[item.index] ??= {
                id: "",
                type: "function",
                function: { name: "", arguments: "" },
              });
              if (item.id) call.id = item.id;
              call.function.name += item.function?.name ?? "";
              call.function.arguments += item.function?.arguments ?? "";
            }
          }
          signal.throwIfAborted();
          if (process.env.OPENROUTER_SESSION_USD && !reported)
            throw Error("OpenRouter did not report usage. Stopping turn.");
          if (!finish || finish === "error")
            throw Error("Incomplete OpenRouter response");
          if (finish === "length") return { stopReason: "max_tokens", usage };
          if (finish === "content_filter")
            return { stopReason: "refusal", usage };
          if (!calls.length && !content)
            throw Error("Empty OpenRouter response");
          for (const call of calls) call.id ||= crypto.randomUUID();
          messages.push({
            role: "assistant",
            content: content || null,
            ...(calls.length ? { tool_calls: calls } : {}),
            ...(details.length ? { reasoning_details: details } : {}),
          });
          if (!calls.length) {
            s.messages = messages;
            await save(s);
            return { stopReason: "end_turn", usage };
          }
          for (const call of calls) {
            signal.throwIfAborted();
            const result = await (
              s.external.has(call.function.name) ? invoke : execute
            )(s, call, conn, send, signal);
            messages.push({
              role: "tool",
              tool_call_id: call.id,
              content: result,
            });
          }
        }
        return { stopReason: "max_turn_requests", usage };
      } catch (e) {
        if (signal.aborted) return { stopReason: "cancelled", usage };
        if (e instanceof acp.RequestError) throw e;
        throw promptError(e, active);
      } finally {
        delete s.controller;
      }
    },
  };
}
async function main() {
  if (process.argv.includes("--version"))
    return console.log("t3-openrouter", manifest.version);
  if (process.argv.includes("--login")) return login();
  apiKey = await key();
  const connection = new acp.AgentSideConnection(
    agent,
    acp.ndJsonStream(
      Writable.toWeb(process.stdout),
      Readable.toWeb(process.stdin),
    ),
  );

  await connection.closed;
  await Promise.all([...sessions.values()].map(disconnect));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
