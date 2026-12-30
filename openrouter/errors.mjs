import { RequestError } from "@agentclientprotocol/sdk";

// Ordinary exceptions become "Internal error" on the ACP wire. Don't expose
// upstream response bodies, headers, prompts, or credentials in the UI.
export function promptError(error, model) {
  const status = Number(error?.status ?? error?.error?.code ?? error?.code);
  const retry = error?.headers?.get?.("retry-after");
  const wait = /^\d+$/.test(retry)
    ? "Retry in " + retry + " seconds"
    : "Retry later";
  const hints = {
    400: "The model rejected the request. Check reasoning, tools and context length.",
    401: "Check your OpenRouter API key.",
    402: "Check the account balance and key spending limit.",
    403: "Access denied. Check the key and routing policies.",
    404: "No compatible endpoint. Check model availability and routing filters.",
    429: "Rate limit reached. " + wait + " or select another model.",
    502: "The upstream provider failed. Retry later or select another model.",
    503: "No endpoint is available right now. Retry later or select another model.",
  };
  const code =
    Number.isInteger(status) && status >= 400 && status < 600 ? status : null;
  let message = code
    ? (hints[code] ?? "The provider rejected the request.")
    : "The request failed.";
  if (
    !code &&
    /^(Session spending limit|Budget requires|Insufficient session budget|No reported cost|OpenRouter did not report usage|Strict routing requires|OpenRouter Free requires|Incomplete OpenRouter response|Empty OpenRouter response)/.test(
      error?.message,
    )
  )
    message = error.message.slice(0, 180);
  return new RequestError(
    -32001,
    "OpenRouter " +
      model +
      (code ? " (HTTP " + code + ")" : "") +
      " — " +
      message,
  );
}
