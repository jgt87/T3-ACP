import { RequestError } from "@agentclientprotocol/sdk";
import { isFree, baseURL } from "./router.mjs";

export const AUTO = "t3-auto:free";
export const autoOption = {
  value: AUTO,
  name: "Auto · Best available · Free",
  description:
    "Ranks free models by uptime and weekly usage. Tries up to three compatible models.",
};
const health = new Map();
const cooldown = new Map();
async function uptime(id, signal) {
  const cached = health.get(id);
  if (cached?.until > Date.now()) return cached.score;
  try {
    const url =
      baseURL +
      "/models/" +
      id.split("/").map(encodeURIComponent).join("/") +
      "/endpoints";
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
    });
    if (!response.ok) return null;
    const { data } = await response.json();
    const endpoints = data.endpoints.filter(
      (e) =>
        e.status === 0 &&
        e.supported_parameters?.includes("tools") &&
        e.uptime_last_5m !== 0,
    );
    const known = endpoints
      .map((e) => e.uptime_last_1d)
      .filter(Number.isFinite);
    const score = !endpoints.length
      ? -1
      : known.length
        ? Math.max(...known)
        : null;
    health.set(id, { score, until: Date.now() + 3600000 });
    return score;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

// Input order is OpenRouter's descending weekly token count. Stable sorting
// keeps that order when two models have the same uptime.
export async function rank(list, messages, effort, signal, lookup = uptime) {
  const images = messages.some(
    (m) =>
      Array.isArray(m.content) && m.content.some((p) => p.type === "image_url"),
  );
  const candidates = list.filter(
    (m) =>
      isFree(m) &&
      (!images || m.capabilities?.includes("image")) &&
      (!effort || effort === "auto" || m.capabilities?.includes("reasoning")) &&
      !(cooldown.get(m.id) > Date.now()),
  );
  const rows = await Promise.all(
    candidates.map(async (model) => ({
      model,
      score: await lookup(model.id, signal),
    })),
  );
  return rows
    .filter((r) => r.score === null || r.score > 0)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map((r) => r.model);
}

export async function* route(candidates, start, selected, signal) {
  if (!candidates.length)
    throw new RequestError(
      -32001,
      "OpenRouter Free: no available models match this request. Retry later or check image, reasoning and model filters.",
    );
  for (const [index, model] of candidates.slice(0, 3).entries()) {
    signal.throwIfAborted();
    let committed = false;
    try {
      const stream = await start(model);
      for await (const part of stream) {
        if (part.error) throw part.error;
        if (!committed) {
          committed = true;
          await selected(model);
        }
        yield part;
      }
      if (!committed) throw { status: 502 };
      return;
    } catch (error) {
      signal.throwIfAborted();
      const status = Number(error.status ?? error.code ?? error.error?.code);
      if (
        committed ||
        (status === 429 &&
          /daily|account|per.minute/i.test(error.message ?? "")) ||
        ![404, 408, 429, 500, 502, 503, 504].includes(status)
      )
        throw error;
      const wait = Number(error.headers?.get?.("retry-after"));
      cooldown.set(
        model.id,
        Date.now() + Math.max(30, Number.isFinite(wait) ? wait : 0) * 1000,
      );
      if (index + 1 >= Math.min(candidates.length, 3)) throw error;
    }
  }
}
