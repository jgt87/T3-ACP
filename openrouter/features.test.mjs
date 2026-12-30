import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { filtered, content, requestFor } from "./router.mjs";
import { compact } from "./state.mjs";
import { execute } from "./tools.mjs";
import { instructions, resolve, search } from "./workspace.mjs";
import { connect, invoke, disconnect } from "./mcp.mjs";
const temp = async (t) => {
  const cwd = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "t3-test-")),
  );
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  return cwd;
};
test("routing, privacy, images, filtering, cap and prompt cache", () => {
  const list = ["anthropic/a", "google/b"].map((id) => ({
    id,
    pricing: { prompt: "0.000001", completion: "0.000002" },
    capabilities: ["image"],
  }));
  const s = { model: list[0].id, list, cost: 0, effort: "low" };
  const env = {
    OPENROUTER_FALLBACKS: "google/b",
    OPENROUTER_PROVIDERS: "Amazon",
    OPENROUTER_ZDR: "1",
    OPENROUTER_DENY_DATA: "1",
    OPENROUTER_SESSION_USD: ".01",
    OPENROUTER_CACHE: "1",
  };
  const body = requestFor(s, [{ role: "system", content: "hi" }], [], env);
  assert.equal(body.provider.zdr, true);
  assert.equal(body.provider.data_collection, "deny");
  assert.equal(body.reasoning.effort, "low");
  assert.deepEqual(
    body.models,
    list.map((m) => m.id),
  );
  assert.equal(body.messages[0].content[0].cache_control.type, "ephemeral");
  assert.ok(body.max_tokens > 0 && body.max_tokens < 5000);
  assert.throws(
    () =>
      requestFor({ ...s, cost: 1 }, [], [], { OPENROUTER_SESSION_USD: "1" }),
    /limit/,
  );
  assert.deepEqual(
    filtered(list, {
      OPENROUTER_CAPABILITIES: "image",
      OPENROUTER_VENDORS: "google",
      OPENROUTER_MAX_PRICE: "2",
    }),
    list.slice(1),
  );
  assert.throws(() => filtered(list, { OPENROUTER_MAX_PRICE: "0" }));
  assert.equal(
    content([{ type: "image", mimeType: "image/png", data: "AA==" }])[0]
      .image_url.url,
    "data:image/png;base64,AA==",
  );
});
test("compaction retains current turn and never leaves orphaned tool results", () => {
  const m = [
    { role: "system", content: "rules" },
    { role: "user", content: "old" },
    { role: "assistant", tool_calls: [{}] },
    { role: "tool", content: "x".repeat(10000) },
    { role: "user", content: "new" },
  ];
  compact(m, 2000);
  assert.equal(m[0].content, "rules");
  assert.equal(m.at(-1).content, "new");
  assert.ok(!m.some((x) => x.role === "tool"));
});
test("precise edits, protected paths, local instructions and search", async (t) => {
  const cwd = await temp(t);
  await fs.writeFile(path.join(cwd, "AGENTS.md"), "test rules");
  await fs.writeFile(path.join(cwd, "a.txt"), "one two two");
  await fs.writeFile(path.join(cwd, "credentials.json"), "private marker");
  assert.match(await instructions(cwd), /test rules/);
  await assert.rejects(resolve(cwd, ".env.local"), /Protected/);
  const edit = (before) =>
    execute(
      { cwd, id: "s" },
      {
        id: "edit",
        function: {
          name: "edit",
          arguments: JSON.stringify({ path: "a.txt", before, after: "NEW" }),
        },
      },
      {
        requestPermission: async () => ({
          outcome: { outcome: "selected", optionId: "yes" },
        }),
      },
      async () => {},
      new AbortController().signal,
    );
  assert.match(await edit("two"), /exact match/);
  assert.match(await edit("one"), /Saved/);
  assert.equal(
    await fs.readFile(path.join(cwd, "a.txt"), "utf8"),
    "NEW two two",
  );
  assert.match(await search(cwd, "NEW"), /a.txt/);
  assert.equal(await search(cwd, "private marker"), "No matches");
});
test("stdio MCP discovery, refusal and authorized invocation", async (t) => {
  const s = { cwd: process.cwd(), id: "s" };
  const code =
    "require('readline').createInterface({input:process.stdin}).on('line',l=>{const {method,id}=JSON.parse(l);if(id==null)return;const result=method==='initialize'?{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'test',version:'1'}}:method==='tools/list'?{tools:[{name:'ping',inputSchema:{type:'object',properties:{}}}]}:{content:[{type:'text',text:'pong'}]};console.log(JSON.stringify({jsonrpc:'2.0',id,result}))})";
  await connect(s, [
    { name: "fixture", command: process.execPath, args: ["-e", code], env: [] },
  ]);
  t.after(() => disconnect(s));
  assert.equal(s.external.size, 1);
  const call = (optionId) =>
    invoke(
      s,
      {
        id: "x",
        function: { name: [...s.external.keys()][0], arguments: "{}" },
      },
      {
        requestPermission: async () => ({
          outcome: { outcome: "selected", optionId },
        }),
      },
      async () => {},
      new AbortController().signal,
    );
  assert.match(await call("no"), /denied/);
  assert.match(await call("yes"), /pong/);
});

test("free provider excludes ambiguous prices and prevents paid fallback or restored selection", () => {
  const valid = {
    id: "test/a:free",
    pricing: { prompt: "0", completion: "0.0" },
  };
  const paid = { id: "test/a", pricing: { prompt: "1", completion: "1" } };
  const list = [
    valid,
    paid,
    { ...valid, id: "test/unknown" },
    { ...valid, pricing: { prompt: "0" } },
    { ...valid, pricing: { ...valid.pricing, request: "0.01" } },
    { id: "openrouter/free" },
  ];
  const free = filtered(list, {}, true);
  assert.deepEqual(free, [valid]);
  assert.throws(() => filtered([paid], {}, true), /No OpenRouter/);
  const body = requestFor(
    { list: free, model: valid.id },
    [],
    [],
    { OPENROUTER_FALLBACKS: paid.id },
    true,
  );
  assert.equal(body.models, undefined);
  assert.equal(body.provider.max_price.prompt, 0);
  assert.throws(
    () => requestFor({ list, model: paid.id }, [], [], {}, true),
    /verified free/,
  );
  assert.throws(
    () =>
      requestFor(
        { list, model: valid.id },
        [],
        [],
        { OPENROUTER_FALLBACKS: paid.id },
        true,
      ),
    /verified free/,
  );
});

import { promptError } from "./errors.mjs";
import { createServer } from "node:http";
test("rate limits reach the ACP message without upstream bodies or credentials", () => {
  const err = promptError(
    {
      status: 429,
      message: "private",
      headers: new Headers({ "retry-after": "30" }),
    },
    "z-ai/glm-5.3:free",
  ).toResult().error;
  assert.match(err.message, /glm-5.3:free.*429.*Retry in 30 seconds/);
  assert.doesNotMatch(JSON.stringify(err), /private/);
  assert.match(promptError({ code: 429 }, "test").message, /Rate limit/);
});
test("HTTP MCP forwards client headers and discovers tools", async (t) => {
  const server = createServer(async (req, res) => {
    if (
      req.method !== "POST" ||
      req.headers.authorization !== "Bearer fixture"
    ) {
      res.writeHead(405).end();
      return;
    }
    let text = "";
    for await (const part of req) text += part;
    const { method, id, params } = JSON.parse(text);
    if (id == null) {
      res.writeHead(202).end();
      return;
    }
    const result =
      method === "initialize"
        ? {
            capabilities: { tools: {} },
            protocolVersion: params.protocolVersion,
            serverInfo: { name: "fixture", version: "1" },
          }
        : {
            tools: [
              { name: "ping", inputSchema: { type: "object", properties: {} } },
            ],
          };
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const s = { id: "test" };
  t.after(async () => {
    await disconnect(s);
    server.close();
  });
  await connect(s, [
    {
      name: "fixture",
      type: "http",
      url: "http://127.0.0.1:" + server.address().port + "/mcp",
      headers: [{ name: "Authorization", value: "Bearer fixture" }],
    },
  ]);
  assert.equal(s.external.size, 1);
});

import { rank, route } from "./auto.mjs";
const autoModel = (id, capabilities = []) => ({
  id: id + ":free",
  capabilities,
  pricing: { prompt: "0", completion: "0" },
});
test("Auto ranks uptime then weekly order, excludes paid, offline and incompatible models", async () => {
  const a = autoModel("a"),
    b = autoModel("b", ["image", "reasoning"]),
    c = autoModel("c", ["image"]);
  const list = [
    a,
    b,
    c,
    autoModel("offline"),
    { ...a, id: "paid" },
    autoModel("unknown"),
  ];
  const lookup = async (id) =>
    ({ "a:free": 90, "b:free": 100, "c:free": 100, "offline:free": -1 })[id] ??
    null;
  assert.deepEqual(await rank(list, [], "auto", undefined, lookup), [
    b,
    c,
    a,
    list.at(-1),
  ]);
  assert.deepEqual(
    await rank(
      list,
      [{ content: [{ type: "image_url" }] }],
      "high",
      undefined,
      lookup,
    ),
    [b],
  );
});
test("Auto skips rate-limited candidates and never retries a partially streamed answer", async () => {
  const signal = new AbortController().signal;
  const candidates = ["first", "second", "third", "fourth"].map((id) =>
    autoModel(id),
  );
  const tried = [],
    chosen = [];
  const start = async (m) => {
    tried.push(m.id);
    if (tried.length === 1) throw { status: 429 };
    return [{ text: "ok" }];
  };
  const consume = async (stream) => {
    for await (const part of stream) assert.equal(part.text, "ok");
  };
  await consume(route(candidates, start, (m) => chosen.push(m.id), signal));
  assert.deepEqual(tried, ["first:free", "second:free"]);
  assert.deepEqual(chosen, ["second:free"]);
  assert.equal(
    (await rank(candidates, [], "auto", signal, async () => 100)).length,
    3,
  );
  let count = 0;
  await assert.rejects(
    consume(
      route(
        candidates,
        () => {
          count++;
          return [{ text: "ok" }, { error: { code: 503 } }];
        },
        () => {},
        signal,
      ),
    ),
    (e) => e.code === 503,
  );
  assert.equal(count, 1);
  count = 0;
  await assert.rejects(
    consume(
      route(
        candidates,
        () => {
          count++;
          throw { status: 502 };
        },
        () => {},
        signal,
      ),
    ),
    (e) => e.status === 502,
  );
  assert.equal(count, 3);
});

import { paidProfiles, profilesFor } from "./auto.mjs";
test("paid Auto profiles preserve popularity order, apply blended rates and stay out of free mode", async () => {
  const paid = (id, price) => ({
    id,
    pricing: { prompt: price, completion: price },
  });
  const expensive = paid("vendor/first", 100),
    balanced = paid("vendor/second", 1.3),
    cheap = paid("vendor/last", 1);
  const list = [
    paid("vendor/offline", 0.001),
    autoModel("free"),
    paid("vendor/unknown", 0.001),
    paid("vendor/batch:batch", 0.01),
    expensive,
    balanced,
    cheap,
  ];
  const health = async (id) =>
    id === "vendor/offline"
      ? 94
      : id === "vendor/unknown"
        ? null
        : id === expensive.id
          ? 95
          : 100;
  const picks = async (id) =>
    rank(list, [], "auto", undefined, health, "t3-auto:" + id);
  assert.deepEqual(await picks("popular"), [expensive, balanced, cheap]);
  assert.equal((await picks("cheapest"))[0], cheap);
  assert.equal((await picks("value"))[0], balanced);
  assert.deepEqual(
    paidProfiles.map((p) => p.cost),
    [90, 40, 0],
  );
  assert.equal(profilesFor(list, true).length, 1);
  assert.equal(profilesFor(list, false).length, 3);
  assert.equal(profilesFor([autoModel("x")], false).length, 0);
  const pool = Array.from({ length: 31 }, (_, i) =>
    paid("vendor/" + i, 31 - i),
  );
  const result = await rank(
    pool,
    [],
    "auto",
    undefined,
    async () => 100,
    "t3-auto:cheapest",
  );
  assert.equal(result.length, 30);
  assert.ok(!result.includes(pool[30]));
});
