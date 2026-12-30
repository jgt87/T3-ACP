import fs from "node:fs";
import path from "node:path";
import os from "node:os";
const root = import.meta.dirname;
const settings = path.join(
  process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"),
  "userdata",
  "settings.json",
);
const original = fs.readFileSync(settings, "utf8");
const data = JSON.parse(original);
const providers = (data.providerInstances ??= {});
for (const [id, displayName, commandPath, commandArgs] of [
  [
    "acpRegistry_openrouter",
    "OpenRouter",
    process.execPath,
    [path.join(root, "openrouter", "agent.mjs")],
  ],
  [
    "acpRegistry_mistral_vibe",
    "Mistral Vibe",
    path.join(root, ".venv", "Scripts", "vibe-acp.exe"),
    [],
  ],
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
