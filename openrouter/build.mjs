import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
process.chdir(path.join(import.meta.dirname, ".."));
await fs.mkdir("dist", { recursive: true });
const output =
  "dist/t3-openrouter" + (process.platform === "win32" ? ".exe" : "");
const main = "dist/agent.cjs";
const result = await build({
  entryPoints: ["openrouter/agent.mjs"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node26",
  outfile: main,
  metafile: true,
});
await fs.writeFile(
  "dist/sea.json",
  JSON.stringify({ main, output, disableExperimentalSEAWarning: true }),
);
execFileSync(process.execPath, ["--build-sea=dist/sea.json"], {
  stdio: "inherit",
});
const licenses = new Set();
for (const file of Object.keys(result.metafile.inputs)) {
  if (!file.includes("node_modules/")) continue;
  let dir = path.dirname(file);
  while (dir !== "." && dir !== "openrouter") {
    const license = (await fs.readdir(dir)).find((name) =>
      /^licen[cs]e(\.md|\.txt)?$/i.test(name),
    );
    if (license) {
      licenses.add(path.join(dir, license));
      break;
    }
    dir = path.dirname(dir);
  }
}
const node = await fetch(
  "https://raw.githubusercontent.com/nodejs/node/" +
    process.version +
    "/LICENSE",
);
if (!node.ok) throw Error("Missing Node license");
let notices =
  (await fs.readFile("LICENSE", "utf8")) + "\nNode.js\n" + (await node.text());
for (const file of [...licenses].sort())
  notices += "\n\n" + file + "\n" + (await fs.readFile(file, "utf8"));
await fs.writeFile("dist/NOTICE.txt", notices);
