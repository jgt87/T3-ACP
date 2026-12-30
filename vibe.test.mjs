import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { discover, local, exe as command } from "./vibe.mjs";
const home = path.resolve("test profile");
const bin = path.join(home, ".local", "bin");
const exe = path.join(bin, command);
const previous = path.join(home, "previous", command);
test("override wins and an invalid override fails explicitly", () => {
  const env = { VIBE_ACP_PATH: previous, PATH: bin };
  assert.equal(
    discover(undefined, env, () => true, home),
    previous,
  );
  assert.throws(
    () => discover(undefined, env, () => false, home),
    /VIBE_ACP_PATH/,
  );
});
test("skip broken or project executables and find a working PATH entry", () => {
  const env = {
    PATH: [path.dirname(local), path.dirname(previous), '"' + bin + '"'].join(
      path.delimiter,
    ),
  };
  assert.equal(
    discover(undefined, env, (file) => file !== previous, home),
    exe,
  );
});
test("look outside PATH, retain earlier custom installs and allow fallback", () => {
  assert.equal(
    discover(undefined, {}, (file) => file === exe, home),
    exe,
  );
  assert.equal(
    discover(previous, {}, (file) => file === previous, home),
    previous,
  );
  assert.equal(
    discover(local, {}, (file) => file === local, home),
    undefined,
  );
});
