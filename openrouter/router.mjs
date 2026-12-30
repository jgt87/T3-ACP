import fs from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { home, freeOnly } from "./state.mjs";
export const baseURL = "https://openrouter.ai/api/v1";
const keyFile = path.join(home, "openrouter.key");
export async function key() {
  return (
    process.env.OPENROUTER_API_KEY ||
    (await fs
      .readFile(keyFile, "utf8")
      .then((k) => k.trim())
      .catch(() => ""))
  );
}
async function account(token, resource) {
  const r = await fetch(baseURL + "/" + resource, {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw Error("OpenRouter " + resource + " returned " + r.status);
  return (await r.json()).data;
}
export async function login() {
  if (!process.stdin.isTTY) throw Error("Use an interactive terminal");
  console.error(
    "Create a key at https://openrouter.ai/keys. This stores a plaintext key in " +
      keyFile +
      ". Press Ctrl+C to cancel. Enter key (hidden):",
  );
  const rl = createInterface({
    input: process.stdin,
    output: new Writable({
      write(c, e, cb) {
        cb();
      },
    }),
    terminal: true,
  });
  const token = (await rl.question("")).trim();
  rl.close();
  if (!token) throw Error("Missing key");
  await account(token, "key");
  await fs.mkdir(home, { recursive: true, mode: 0o700 });
  const tmp = keyFile + "." + crypto.randomUUID();
  await fs.writeFile(tmp, token, { mode: 0o600, flag: "wx" });
  await fs.rename(tmp, keyFile);
  console.error("OpenRouter key verified and saved.");
}
export async function credits(token) {
  const [k, c] = await Promise.all([
    account(token, "key"),
    account(token, "credits").catch(() => null),
  ]);
  return (
    "Key remaining: " +
    (k.limit_remaining == null ? "no key cap" : "$" + k.limit_remaining) +
    "\nAccount remaining: " +
    (c
      ? "$" + (c.total_credits - c.total_usage).toFixed(4)
      : "unavailable for this key")
  );
}
const split = (v) =>
  v
    ?.split(",")
    .map((x) => x.trim())
    .filter(Boolean) ?? [];
export function isFree(m) {
  const zero = (v) =>
    v === 0 || (typeof v === "string" && /^0(?:[.]0+)?$/.test(v));
  return Boolean(
    m?.id.endsWith(":free") &&
    zero(m.pricing?.prompt) &&
    zero(m.pricing?.completion) &&
    Object.values(m.pricing).every(zero),
  );
}
export function filtered(list, env = process.env, onlyFree = freeOnly) {
  const vendors = split(env.OPENROUTER_VENDORS);
  const required = split(env.OPENROUTER_CAPABILITIES);
  const price = env.OPENROUTER_MAX_PRICE;
  const result = list.filter(
    (m) =>
      (!onlyFree || isFree(m)) &&
      (!vendors.length || vendors.includes(m.id.split("/")[0])) &&
      required.every((k) => m.capabilities?.includes(k)) &&
      (!price ||
        [m.pricing?.prompt, m.pricing?.completion].every(
          (v) =>
            v != null && Number(v) >= 0 && Number(v) * 1e6 <= Number(price),
        )),
  );
  if (!result.length) throw Error("No OpenRouter models match filters");
  return result;
}
export function content(prompt) {
  const parts = prompt.map((p) => {
    if (p.type === "image") {
      if (
        !/^image\/(png|jpeg|webp|gif)$/.test(p.mimeType) ||
        p.data.length > 14000000
      )
        throw Error("Unsupported or oversized image");
      return {
        type: "image_url",
        image_url: { url: "data:" + p.mimeType + ";base64," + p.data },
      };
    }
    return { type: "text", text: p.text ?? p.resource?.text ?? p.uri ?? "" };
  });
  return parts.some((p) => p.type === "image_url")
    ? parts
    : parts.map((p) => p.text).join("\n");
}
export function requestFor(
  s,
  messages,
  tools,
  env = process.env,
  onlyFree = freeOnly,
) {
  const provider = { require_parameters: true };
  if (env.OPENROUTER_ZDR === "1") provider.zdr = true;
  if (env.OPENROUTER_DENY_DATA === "1") provider.data_collection = "deny";
  const order = split(env.OPENROUTER_PROVIDERS);
  if (order.length) provider.order = order;
  if (env.OPENROUTER_STRICT_PROVIDERS === "1") {
    if (!order.length)
      throw Error("Strict routing requires OPENROUTER_PROVIDERS");
    provider.only = order;
    provider.allow_fallbacks = false;
  }
  const models = [
    s.model,
    ...split(env.OPENROUTER_FALLBACKS).filter(
      (id) => id !== s.model && s.list.some((m) => m.id === id),
    ),
  ].slice(0, 3);
  if (onlyFree) {
    if (!models.every((id) => isFree(s.list.find((m) => m.id === id))))
      throw Error("OpenRouter Free requires verified free models");
    provider.max_price = { prompt: 0, completion: 0, request: 0, image: 0 };
  }
  const body = {
    model: s.model,
    messages,
    tools,
    provider,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (models.length > 1) body.models = models;
  if (s.effort && s.effort !== "auto") body.reasoning = { effort: s.effort };
  if (env.OPENROUTER_CACHE === "1" && s.model.startsWith("anthropic/")) {
    body.messages = [
      {
        role: "system",
        content: [
          {
            type: "text",
            text: messages[0].content,
            cache_control: { type: "ephemeral" },
          },
        ],
      },
      ...messages.slice(1),
    ];
  }
  const limit = env.OPENROUTER_SESSION_USD;
  if (limit) {
    const left = Number(limit) - s.cost;
    if (!(left > 0)) throw Error("Session spending limit reached");
    const rates = models.map((id) => s.list.find((m) => m.id === id)?.pricing);
    const unit = (field) =>
      Math.max(...rates.map((p) => Number(p?.[field] ?? NaN)));
    if (
      rates.some((p) => !(Number(p?.prompt) >= 0 && Number(p?.completion) >= 0))
    )
      throw Error("Budget requires known rates");
    const remaining =
      left -
      unit("prompt") * Buffer.byteLength(JSON.stringify(body)) -
      Math.max(...rates.map((p) => Number(p.request || 0)));
    if (!(remaining > unit("completion")))
      throw Error("Insufficient session budget for this request");
    if (unit("completion") > 0)
      body.max_tokens = Math.min(
        8192,
        Math.floor(remaining / unit("completion")),
      );
  }
  return body;
}
