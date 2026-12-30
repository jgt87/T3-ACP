# Changelog

## 1.2.0

- Added paid OpenRouter Auto profiles for Cheapest, Best Value and Popular. Weekly popularity carries 10%, 60% and 100% of the score respectively, with cost accounting for the remainder.
- Added optional Auto selection to OpenRouter Free using 24-hour endpoint uptime and weekly usage, with bounded free-only failover.
- Bundled all four opt-in profiles in the Windows x64 executable. Existing launch arguments and default model selections are unchanged.

## 1.1.1

- OpenRouter and OpenRouter Free now report rate limits with the model ID, HTTP status and retry guidance when available. Rate limits still apply.
- Both modes advertise HTTP and SSE MCP support so T3 Code can pass remote servers to the agent. Server authentication is still required where applicable.

## 1.1.0

- The standalone Windows x64 agent supports `--free-only` and `--version`. Existing commands without arguments keep the full catalog.

- Added OpenRouter Free as a separate source installation with isolated session history, zero-price filtering and request-time checks. The installer defaults to all three entries. The original `both` option still selects OpenRouter and Mistral Vibe.

## 1.0.0

- Added OpenRouter coding threads with hourly catalog discovery, context and pricing labels, images, reasoning controls, MCP tools, usage checks and optional routing preferences.
- Added workspace instructions, exact edits, ripgrep, Git summaries, approval prompts, local session reload and automatic context compaction.
- Added provider selection, existing Vibe detection, isolated Vibe installation, diagnostics, update, uninstall and profile recovery.
- Added Windows, Linux and macOS CI and a standalone Windows x64 OpenRouter executable. The Windows executable is unsigned. Vibe remains a separate upstream installation.
