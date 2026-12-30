import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
test("registration, removal and targeted recovery preserve unrelated settings", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "t3-profile-"));
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 4 }));
  const dir = path.join(root, "userdata"),
    file = path.join(dir, "settings.json");
  await fs.mkdir(dir);
  await fs.writeFile(
    file,
    JSON.stringify({ providerInstances: { codex: { driver: "codex" } } }),
  );
  const run = (...args) =>
    execFileSync(process.execPath, ["register.mjs", ...args], {
      env: { ...process.env, T3CODE_HOME: root },
      encoding: "utf8",
    });
  const read = async () => JSON.parse(await fs.readFile(file, "utf8"));
  run("register", "openrouter");
  const original = await read();
  assert.equal(
    original.providerInstances.acpRegistry_openrouter.driver,
    "acpRegistry",
  );
  assert.ok(original.providerInstances.codex);
  run("register", "free");
  const added = await read();
  const free = added.providerInstances.acpRegistry_openrouter_free;
  assert.equal(free.displayName, "OpenRouter Free");
  assert.equal(free.config.commandArgs.at(-1), "--free-only");
  assert.deepEqual(
    added.providerInstances.acpRegistry_openrouter,
    original.providerInstances.acpRegistry_openrouter,
  );
  run("uninstall", "free");
  assert.deepEqual(await read(), original);
  assert.equal(run("register", "openrouter").includes("backup"), false);
  const fileName = run("uninstall", "openrouter").match(/\d+\.json/)[0];
  const removed = await read();
  assert.equal(removed.providerInstances.acpRegistry_openrouter, undefined);
  await fs.writeFile(file, JSON.stringify({ ...removed, other: true }));
  run("restore", fileName);
  assert.deepEqual(await read(), { ...original, other: true });
});
