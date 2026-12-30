import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
export const windows = process.platform === "win32";
export const restricted =
  /^(?:\.env(?:\..*)?|\.git|\.ssh|\.aws|\.gnupg|\.npmrc|\.netrc|\.pypirc|\.t3|\.vibe|T3-ACP-private|openrouter\.key|id_(rsa|ed25519)|credentials(?:\.json)?|secrets?(?:\..*)?|.*\.(pem|key|pfx|p12))$/i;
export async function resolve(root, name, create = false) {
  if (!name || name.includes(":") || path.isAbsolute(name))
    throw Error("Expected relative workspace path");
  if (root.split(path.sep).some((p) => /^T3-ACP-private$/i.test(p)))
    throw Error("Protected path");
  const target = path.resolve(root, name);
  const rel = path.relative(root, target);
  if (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))
    throw Error("Outside workspace");
  let cursor = root;
  for (const part of rel.split(path.sep)) {
    if (restricted.test(part) || (windows && /[ .]$/.test(part)))
      throw Error("Protected path");
    cursor = path.join(cursor, part);
    let stat;
    try {
      stat = await fs.lstat(cursor);
    } catch (e) {
      if (create && cursor === target && e.code === "ENOENT")
        return { target, exists: false };
      throw e;
    }
    if (
      stat.isSymbolicLink() ||
      (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))
    )
      throw Error("Links and special files are unsupported");
    if (stat.isFile() && stat.size > 1048576) throw Error("File exceeds 1 MiB");
  }
  return { target, exists: true };
}
export async function instructions(root, name = ".") {
  await resolve(root, name, true);
  const notes = [];
  let dir = ".";
  for (const segment of [
    "",
    ...path.normalize(name).split(path.sep).slice(0, -1),
  ]) {
    dir = path.join(dir, segment);
    const file = path.join(dir, "AGENTS.md");
    try {
      const { target } = await resolve(root, file);
      notes.push(
        file + "\n" + (await fs.readFile(target, "utf8")).slice(0, 12000),
      );
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  return notes.join("\n").slice(-24000);
}
export async function gitInfo(cwd, action, signal) {
  if (!["status", "diff", "staged"].includes(action))
    throw Error("Invalid Git action");
  const args =
    action === "status"
      ? ["status", "--short", "--branch"]
      : [
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--stat",
          ...(action === "staged" ? ["--cached"] : []),
        ];
  return (
    await run(
      "git",
      [
        "--no-optional-locks",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "submodule.recurse=false",
        ...args,
        "--",
        ".",
      ],
      { cwd, signal, timeout: 5000, windowsHide: true },
    )
  ).stdout;
}
export async function search(root, query, signal) {
  if (!query.trim() || query.length > 1000) throw Error("Invalid search text");
  const opts = {
    cwd: root,
    signal,
    timeout: 12000,
    windowsHide: true,
    maxBuffer: 4194304,
  };
  const files = (
    await run("rg", ["--no-config", "--files", "-0", "."], opts)
  ).stdout
    .split("\0")
    .filter(Boolean);
  const result = [];
  for (let i = 0; i < files.length; i += 64) {
    const safe = (
      await Promise.all(
        files.slice(i, i + 64).map(async (name) => {
          try {
            await resolve(root, name);
            return name;
          } catch {
            return null;
          }
        }),
      )
    ).filter(Boolean);
    if (!safe.length) continue;
    try {
      result.push(
        (
          await run(
            "rg",
            [
              "--no-config",
              "-n",
              "-H",
              "-F",
              "--max-columns",
              "300",
              "--max-count",
              "10",
              "--",
              query,
              ...safe,
            ],
            opts,
          )
        ).stdout,
      );
    } catch (e) {
      if (e.code !== 1) throw Error("Search failed or exceeded output limit");
    }
    if (result.join("").length >= 40000) break;
  }
  return result.join("") || "No matches";
}
