import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execute } from "./tools.mjs";
test("workspace, permissions, and edit previews", async (t) => {
  const cwd = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "acp-tools-")),
  );
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const events = [];
  let allow = false,
    requests = 0;
  const conn = {
    requestPermission: async () => {
      requests++;
      return {
        outcome: { outcome: "selected", optionId: allow ? "yes" : "no" },
      };
    },
  };
  const call = (name, args) =>
    execute(
      { id: "s", cwd },
      { id: "test", function: { name, arguments: JSON.stringify(args) } },
      conn,
      async (e) => events.push(e),
      new AbortController().signal,
    );
  assert.match(await call("read", { path: "../private" }), /Outside/);
  const input = { path: "check.txt", content: "hello" };
  assert.match(await call("write", input), /denied/);
  assert.match(await call("shell", { command: "New-Item denied" }), /denied/);
  assert.deepEqual(await fs.readdir(cwd), []);
  allow = true;
  assert.match(await call("write", input), /Saved/);
  assert.equal(await call("read", input), "hello");
  assert.match(
    await call("shell", {
      command:
        process.platform !== "win32" ? "echo works" : 'Write-Output "works"',
    }),
    /works/,
  );
  assert.equal(requests, 4);
  assert.equal(events[0].content[0].newText, "hello");
  assert.equal(events.at(-1).status, "completed");
});

import { makeCatalog, modelOption } from "./catalog.mjs";
test("model labels preserve IDs, price precision, context and vendor metadata", () => {
  const option = modelOption({
    id: "mistralai/test",
    name: "Mistral: Test",
    context_length: 131072,
    pricing: { prompt: "0.0000003", completion: "0.0000012345" },
  });
  assert.equal(option.value, "mistralai/test");
  assert.equal(
    option.name,
    "Mistral · Test · 131K · Paid $0.30/$1.2345 per 1M",
  );
  assert.match(option.description, /131,072 tokens/);
  assert.match(
    option._meta["jgt87.github.io/t3-acp/iconUrl"],
    /brands\/mistral.svg$/,
  );
  assert.equal(
    modelOption({
      id: "qwen/test:free",
      name: "Qwen: Qwen4 (free)",
      pricing: { prompt: "0", completion: "0" },
    }).name,
    "Qwen4 · Free",
  );
  assert.match(
    modelOption({ id: "new/test", pricing: { prompt: "-1", completion: "0" } })
      .name,
    /Variable pricing/,
  );
  assert.equal(
    modelOption({ id: "openrouter/free" }).name,
    "OpenRouter · Free",
  );
});
test("hourly cache survives agent launches, filters models and tolerates outages", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "acp-catalog-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "models.json");
  let now = 0,
    calls = 0;
  const launch = () =>
    makeCatalog(
      file,
      async () => {
        if (++calls > 2) throw Error("offline");
        return Response.json({
          data: [
            {
              id: "test/" + calls,
              architecture: { output_modalities: ["text"] },
              supported_parameters: ["tools"],
            },
            { id: "no/tools" },
          ],
        });
      },
      () => now,
    );
  const first = launch();
  await Promise.all([first(), first()]);
  assert.equal(calls, 1);
  now = 3599999;
  assert.deepEqual(
    (await launch()()).map((m) => m.id),
    ["test/1"],
  );
  assert.equal(calls, 1);
  now++;
  assert.equal((await first())[0].id, "test/2");
  now += 3600000;
  assert.equal((await launch()())[0].id, "test/2");
  assert.equal(calls, 3);
  await fs.unlink(file);
  assert.equal((await launch()())[0].id, "openrouter/free");
});
