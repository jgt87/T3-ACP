import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const hour = 60 * 60 * 1000;
const cacheFile = path.join(
  process.env.LOCALAPPDATA || os.homedir(),
  "T3-ACP",
  "models-v3.json",
);
const aliases = new Map(
  Object.entries({
    "meta-llama": "meta",
    mistralai: "mistral",
    "x-ai": "xai",
    "bytedance-seed": "bytedance",
    rekaai: "reka",
    "prime-intellect": "primeintellect",
  }),
);
const brands = new Set(
  "openrouter subquadratic bytedance xai mistral reka relace sakana cohere ibm-granite fireworks aion-labs nvidia prism-ml reflection perceptron elorian motif-technologies kt liquid radixark thinkingmachines particle-ai baidu xiaomi inclusionai amazon z-ai recursive minimax stepfun upstage qwen openai deepseek nex-agi meta google anthropic tencent moonshotai primeintellect".split(
    " ",
  ),
);

const price = new Intl.NumberFormat("en-US", {
  maximumSignificantDigits: 8,
  useGrouping: false,
});
function perMillion(value) {
  if (
    value == null ||
    String(value).trim() === "" ||
    !Number.isFinite(Number(value)) ||
    Number(value) < 0
  )
    return null;
  const amount = price.format(Number(value) * 1e6);
  return "$" + (/[.]\d$/.test(amount) ? amount + "0" : amount);
}

export function modelOption(model) {
  const { id, pricing, context_length: size } = model;
  const [slug, shortId] = id.split("/");
  const brand = aliases.get(slug) ?? slug;
  const icon = brands.has(brand) ? brand : "openrouter";
  const raw = (
    id === "openrouter/free" ? "OpenRouter" : model.name || shortId || id
  )
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\(free\)$/i, "");
  const colon = raw.indexOf(": ");
  const vendor =
    colon > 0
      ? raw.slice(0, colon).trim()
      : ({
          rekaai: "Reka",
          qwen: "Qwen",
          openrouter: "OpenRouter",
          amazon: "Amazon",
        }[slug] ?? slug);
  const title = colon > 0 ? raw.slice(colon + 2).trim() : raw;
  const label = title.toLowerCase().startsWith(vendor.toLowerCase())
    ? title
    : vendor + " · " + title;
  const input = perMillion(pricing?.prompt),
    output = perMillion(pricing?.completion);
  const free =
    id === "openrouter/free" ||
    (input === "$0" && output === "$0" && Number(pricing?.request ?? 0) === 0);
  const cost = free
    ? "Free"
    : input && output
      ? "Paid " + input + "/" + output + " per 1M"
      : "Variable pricing";
  const context =
    size >= 1e6
      ? Number((size / 1e6).toFixed(2)) + "M"
      : size >= 1000
        ? Math.round(size / 1000) + "K"
        : size;
  const suffix = [context, cost].filter(Boolean).join(" · ");
  return {
    value: id,
    name: label + " · " + suffix,
    description: [
      size ? size.toLocaleString("en-US") + " tokens" : null,
      free
        ? "Free"
        : input && output
          ? input + " input / " + output + " output per million tokens (USD)"
          : cost,
    ]
      .filter(Boolean)
      .join(" · "),
    _meta: {
      "jgt87.github.io/t3-acp/vendor": vendor,
      "jgt87.github.io/t3-acp/iconUrl":
        "https://openrouter.ai/images/icons/brands/" + icon + ".svg",
    },
  };
}

export function makeCatalog(file = cacheFile, request = fetch, now = Date.now) {
  let current, pending;
  async function refresh() {
    try {
      const stored = JSON.parse(await fs.readFile(file, "utf8"));
      if (
        stored?.models?.length &&
        Array.isArray(stored.models) &&
        stored.models.every((m) => typeof m?.id === "string") &&
        stored.time <= now()
      ) {
        current = stored;
        if (now() - stored.time < hour) return stored.models;
      }
    } catch {
      /* First run or unreadable cache. */
    }
    try {
      const res = await request(
        "https://openrouter.ai/api/v1/models?supported_parameters=tools&sort=top-weekly",
        { signal: AbortSignal.timeout(4500) },
      );
      if (!res.ok) throw Error("Catalog unavailable");
      const { data } = await res.json();
      const models = data
        .filter(
          (m) =>
            typeof m?.id === "string" &&
            m.supported_parameters?.includes("tools") &&
            m.architecture?.output_modalities?.includes("text"),
        )
        .map(
          ({
            id,
            name,
            context_length,
            pricing,
            architecture,
            supported_parameters,
          }) => ({
            capabilities: [
              ...supported_parameters,
              ...(architecture.input_modalities ?? []),
            ],
            id,
            name,
            context_length,
            pricing,
          }),
        );
      if (!models.length) throw Error("No tool models");
      current = { time: now(), models };
      const temp = file + "." + crypto.randomUUID() + ".tmp";
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(temp, JSON.stringify(current), {
          flag: "wx",
          mode: 0o600,
        });
        await fs.rename(temp, file);
      } catch {
        await fs.unlink(temp).catch(() => {});
      }
      return models;
    } catch {
      return current?.models ?? [{ id: "openrouter/free", name: "OpenRouter" }];
    }
  }
  return function models() {
    if (current && now() >= current.time && now() - current.time < hour)
      return Promise.resolve(current.models);
    return (pending ??= refresh().finally(() => {
      pending = undefined;
    }));
  };
}
