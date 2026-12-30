import fs from "node:fs";
import path from "node:path";
import {
  settings,
  vibeId,
  discover,
  installLocal,
  local,
  probe,
} from "./vibe.mjs";
const root = import.meta.dirname;
const original = fs.readFileSync(settings, "utf8");
const data = JSON.parse(original);
const providers = (data.providerInstances ??= {});
const previous = providers[vibeId]?.config?.commandPath;
const external = discover(previous);
if (!external && process.argv.includes("--install")) installLocal();
if (!external && !probe(local))
  throw Error("Vibe ACP unavailable. Run setup.ps1.");
const vibe = external ?? local;
console.log(
  external ? "Using existing Vibe ACP:" : "Using isolated Vibe ACP:",
  vibe,
);
for (const [id, displayName, commandPath, commandArgs] of [
  [
    "acpRegistry_openrouter",
    "OpenRouter",
    process.execPath,
    [path.join(root, "openrouter", "agent.mjs")],
  ],
  [vibeId, "Mistral Vibe", vibe, []],
]) {
  for (const file of [commandPath, ...commandArgs]) fs.accessSync(file);
  const existing = providers[id];
  if (
    existing &&
    (existing.driver !== "acpRegistry" ||
      existing.config?.source !== "local" ||
      existing.displayName !== displayName)
  )
    throw Error("Provider ID already in use: " + id);
  providers[id] = {
    enabled: true,
    ...existing,
    driver: "acpRegistry",
    displayName,
    config: { ...existing?.config, source: "local", commandPath, commandArgs },
  };
}
const updated = JSON.stringify(data, null, 2) + "\n";
if (original !== updated) {
  const temp = settings + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(temp, updated, { flag: "wx", mode: 0o600 });
  if (fs.readFileSync(settings, "utf8") !== original)
    throw Error("Settings changed. Retry registration.");
  fs.renameSync(temp, settings);
}
console.log("Registered OpenRouter and Mistral Vibe");
