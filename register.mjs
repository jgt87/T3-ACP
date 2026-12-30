import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import {
  settings,
  vibeId,
  discover,
  installLocal,
  local,
  probe,
  win,
} from "./vibe.mjs";
const root = import.meta.dirname;
const [action = "register", choice] = process.argv.slice(2);
const ids = {
  openrouter: "acpRegistry_openrouter",
  free: "acpRegistry_openrouter_free",
  vibe: vibeId,
};
const agent = path.join(root, "openrouter", "agent.mjs");
const exists = fs.existsSync(settings);
const original = exists ? fs.readFileSync(settings, "utf8") : "{}";
const data = JSON.parse(original);
const providers = (data.providerInstances ??= {});
const backup = path.join(path.dirname(settings), "t3-acp-backups");
function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit" });
  if (r.status !== 0)
    throw Error(cmd + " failed. Verify installation and PATH.");
}
function version(cmd, args = ["--version"]) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: 6000,
    windowsHide: true,
  });
  return r.status === 0 ? r.stdout.trim().split("\n")[0] : "unavailable";
}
function persist() {
  const contents = JSON.stringify(data, null, 2) + "\n";
  if (contents === original) return;
  if (fs.readFileSync(settings, "utf8") !== original)
    throw Error("Settings changed, retry");
  fs.mkdirSync(backup, { recursive: true, mode: 0o700 });
  const name = Date.now() + ".json";
  fs.writeFileSync(path.join(backup, name), original, {
    flag: "wx",
    mode: 0o600,
  });
  const tmp = settings + "." + crypto.randomUUID() + ".tmp";
  fs.writeFileSync(tmp, contents, { flag: "wx", mode: 0o600 });
  if (fs.readFileSync(settings, "utf8") !== original)
    throw Error("Settings changed, retry");
  fs.renameSync(tmp, settings);
  console.log("Settings backup:", name);
}
function npm() {
  run(win ? "cmd.exe" : "npm", [
    ...(win ? ["/d", "/c", "npm.cmd"] : []),
    "ci",
    "--prefix",
    "openrouter",
    "--ignore-scripts",
    "--no-fund",
  ]);
}
async function main() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 16))
    throw Error("Use Node 22.16 or newer");
  if (action === "doctor") {
    console.log(
      "Node",
      process.version,
      "T3",
      win
        ? version("cmd.exe", ["/d", "/c", "t3.cmd", "--version"])
        : version("t3"),
      "profile",
      exists ? "found" : "missing",
    );
    for (const cmd of ["git", "rg", "uv", win ? "pwsh" : "sh"])
      console.log(
        cmd,
        cmd === "sh" ? version("sh", ["-c", "echo available"]) : version(cmd),
      );
    for (const [name, id] of Object.entries(ids)) {
      const p = providers[id];
      console.log(
        name,
        !p
          ? "not registered"
          : p.driver !== "acpRegistry" || p.config?.source !== "local"
            ? "unexpected provider type"
            : fs.existsSync(p.config.commandPath) &&
                (p.config.commandArgs ?? []).every(
                  (f) => f === "--free-only" || fs.existsSync(f),
                )
              ? "registered"
              : "missing executable or script",
      );
    }
    console.log("OpenRouter credentials: verify in provider settings");
    return;
  }
  if (!exists) throw Error("Initialize T3 Code first or set T3CODE_HOME");
  if (action === "restore") {
    if (!/^\d+\.json$/.test(choice))
      throw Error("Supply the timestamp.json printed by setup");
    const old = JSON.parse(fs.readFileSync(path.join(backup, choice), "utf8"));
    for (const id of Object.values(ids)) {
      if (old.providerInstances?.[id])
        providers[id] = old.providerInstances[id];
      else delete providers[id];
    }
    persist();
    return;
  }
  if (
    !["register", "install", "--install", "update", "uninstall"].includes(
      action,
    )
  )
    throw Error("Expected install, update, uninstall, restore or doctor");
  let selected = choice;
  if (!selected && action === "install" && process.stdin.isTTY) {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    selected = (
      await rl.question("Providers [all/openrouter/free/vibe/both]: ")
    ).trim();
    rl.close();
  }
  const names =
    selected === "both"
      ? ["openrouter", "vibe"]
      : selected && selected !== "all"
        ? selected.split(",")
        : Object.keys(ids).filter(
            (k) => action !== "update" || providers[ids[k]],
          );
  if (!names.length || names.some((n) => !Object.hasOwn(ids, n)))
    throw Error("Choose openrouter, free, vibe, both or all");
  if (action === "update") {
    run("git", ["pull", "--ff-only"]);
    run(process.execPath, ["register.mjs", "install", names.join(",")]);
    return;
  }
  for (const name of names) {
    const id = ids[name],
      existing = providers[id];
    const displayName =
      name === "vibe"
        ? "Mistral Vibe"
        : name === "free"
          ? "OpenRouter Free"
          : "OpenRouter";
    if (
      existing &&
      (existing.driver !== "acpRegistry" ||
        existing.config?.source !== "local" ||
        existing.displayName !== displayName)
    )
      throw Error("Provider ID already in use: " + id);
    if (action === "uninstall") {
      delete providers[id];
      continue;
    }
    let commandPath = process.execPath,
      commandArgs = [agent];
    if (name === "vibe") {
      const external = discover(existing?.config?.commandPath);
      if (!external && action !== "register") installLocal();
      if (!external && !probe(local))
        throw Error("Install Vibe or uv, or choose openrouter");
      commandPath = external ?? local;
      commandArgs = [];
      console.log(
        external ? "Using existing Vibe ACP:" : "Using isolated Vibe ACP:",
        commandPath,
      );
    } else {
      if (name === "free") commandArgs.push("--free-only");
      if (action === "install" && name === names.find((n) => n !== "vibe"))
        npm();
      fs.accessSync(agent);
      if (version("rg") === "unavailable")
        console.warn("Install ripgrep to enable search");
    }
    providers[id] = {
      enabled: true,
      ...existing,
      driver: "acpRegistry",
      displayName,
      config: {
        ...existing?.config,
        source: "local",
        commandPath,
        commandArgs,
      },
    };
  }
  persist();
  console.log(
    action === "uninstall" ? "Removed" : "Registered",
    names.join(", "),
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
