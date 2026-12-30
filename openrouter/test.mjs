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
    await call("shell", { command: 'Write-Output "works"' }),
    /works/,
  );
  assert.equal(requests, 4);
  assert.equal(events[0].content[0].newText, "hello");
  assert.equal(events.at(-1).status, "completed");
});
