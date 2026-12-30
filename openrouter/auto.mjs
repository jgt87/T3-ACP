import { RequestError } from "@agentclientprotocol/sdk";
import { isFree, baseURL } from "./router.mjs";

export const AUTO = "t3-auto:free";
export const autoOption = {
  value: AUTO,
  name: "Auto · Best available · Free",
  description:
    "Ranks free models by uptime and weekly usage. Tries up to three compatible models.",
};
export const paidProfiles = [
  { value: "t3-auto:cheapest", name: "Auto · Cheapest · Paid", cost: 90 },
  { value: "t3-auto:value", name: "Auto · Best Value · Paid", cost: 60 },
  { value: "t3-auto:popular", name: "Auto · Popular · Paid", cost: 0 },
].map((p) => ({
  ...p,
  description:
    p.cost +
    "% cost, " +
    (100 - p.cost) +
    "% weekly popularity. Paid models only.",
}));

function eligible(model) {
  return (
    !model.id.includes(":") &&
    ["prompt", "completion"].every(
      (k) =>
        Number.isFinite(Number(model.pricing?.[k])) &&
        Number(model.pricing[k]) > 0,
    ) &&
    Number(model.pricing?.request ?? 0) === 0
  );
}
export function profilesFor(list, freeOnly) {
  return freeOnly ? [autoOption] : list.some(eligible) ? paidProfiles : [];
}
function blended(model) {
  return (
    0.8 * Number(model.pricing.prompt) + 0.2 * Number(model.pricing.completion)
  );
}
function paidOrder(rows, profile) {
  const pool = rows.filter((r) => r.score >= 95).map((r) => r.model);
  if (!profile.cost || pool.length < 2) return pool;
  const min = Math.min(...pool.map(blended));
  return pool
    .map((model, index) => ({
      model,
      points:
        (profile.cost * min) / blended(model) +
        (100 - profile.cost) * (1 - index / (pool.length - 1)),
    }))
    .sort((a, b) => b.points - a.points)
    .map((r) => r.model);
}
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
export async function rank(
  list,
  messages,
  effort,
  signal,
  lookup = uptime,
  profileId = AUTO,
) {
  const profile = paidProfiles.find((p) => p.value === profileId);
  if (!profile && profileId !== AUTO) throw Error("Unknown Auto profile");
  const images = messages.some(
    (m) =>
      Array.isArray(m.content) && m.content.some((p) => p.type === "image_url"),
  );
  const candidates = list.filter(
    (m) =>
      (profile ? eligible(m) : isFree(m)) &&
      (!images || m.capabilities?.includes("image")) &&
      (!effort || effort === "auto" || m.capabilities?.includes("reasoning")) &&
      !(cooldown.get(m.id) > Date.now()),
  );
  const rows = await Promise.all(
    candidates
      .slice(0, profile ? 30 : candidates.length)
      .map(async (model) => ({
        model,
        score: await lookup(model.id, signal),
      })),
  );
  if (profile) return paidOrder(rows, profile);
  return rows
    .filter((r) => r.score === null || r.score > 0)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .map((r) => r.model);
}

export async function* route(candidates, start, selected, signal) {
  if (!candidates.length)
    throw new RequestError(
      -32001,
      "OpenRouter Auto: no available models match this request. Retry later or check image, reasoning and model filters.",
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
