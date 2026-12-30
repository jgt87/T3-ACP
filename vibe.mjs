import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const root = import.meta.dirname;
export const settings = path.join(
  process.env.T3CODE_HOME || path.join(os.homedir(), ".t3"),
  "userdata",
  "settings.json",
);
export const vibeId = "acpRegistry_mistral_vibe";
export const local = path.join(root, ".venv", "Scripts", "vibe-acp.exe");

export function probe(file) {
  if (!file || !path.isAbsolute(file) || !fs.existsSync(file)) return false;
  const result = spawnSync(file, ["--version"], {
    windowsHide: true,
    timeout: 8000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return (
    result.status === 0 && /vibe-acp\b/i.test(result.stdout + result.stderr)
  );
}

export function discover(
  previous,
  env = process.env,
  works = probe,
  home = os.homedir(),
) {
  if (env.VIBE_ACP_PATH) {
    if (!works(env.VIBE_ACP_PATH))
      throw Error(
        "VIBE_ACP_PATH must point to a working absolute vibe-acp.exe path",
      );
    return env.VIBE_ACP_PATH;
  }
  const dirs = [
    ...(env.PATH || "")
      .split(path.delimiter)
      .map((dir) => dir.replace(/^"|"$/g, "")),
    env.UV_TOOL_BIN_DIR,
    env.PIPX_BIN_DIR,
    path.join(home, ".local", "bin"),
    path.join(home, ".vibe", "bin"),
    path.join(
      home,
      ".local",
      "share",
      "uv",
      "tools",
      "mistral-vibe",
      "Scripts",
    ),
    path.join(home, "pipx", "venvs", "mistral-vibe", "Scripts"),
  ];
  const candidates = dirs
    .filter((dir) => dir && path.isAbsolute(dir))
    .map((dir) => path.join(dir, "vibe-acp.exe"));
  if (previous) candidates.push(previous);
  return [...new Set(candidates)].find(
    (file) =>
      path.resolve(file).toLowerCase() !== local.toLowerCase() &&
      path.basename(file).toLowerCase() === "vibe-acp.exe" &&
      works(file),
  );
}

export function installLocal() {
  const python = path.join(root, ".venv", "Scripts", "python.exe");
  function uv(args) {
    const result = spawnSync("uv.exe", args, { cwd: root, stdio: "inherit" });
    if (result.error || result.status !== 0)
      throw Error(
        "Could not install Vibe. Install uv or set VIBE_ACP_PATH to an existing vibe-acp.exe.",
      );
  }
  if (!fs.existsSync(python)) uv(["venv", "--python", "3.13", ".venv"]);
  uv(["pip", "install", "--python", python, "-r", "requirements.txt"]);
}
