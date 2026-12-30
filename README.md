# T3-ACP

[![Tests](https://github.com/jgt87/T3-ACP/actions/workflows/test.yml/badge.svg)](https://github.com/jgt87/T3-ACP/actions/workflows/test.yml) · [Releases](https://github.com/jgt87/T3-ACP/releases) · [MIT](LICENSE)

Use OpenRouter, OpenRouter Free or Mistral Vibe for coding threads in [T3 Code](https://github.com/pingdotgg/t3code). All three run as local [ACP](https://agentclientprotocol.com/) agents, so you can update the desktop app independently.

| Provider | How it works |
| --- | --- |
| OpenRouter | A standalone agent calls OpenRouter directly. Choose a tool-capable model, attach images, search a repository, review edits, run commands and use MCP tools. |
| [OpenRouter Free](#openrouter-free) | A separate picker entry for verified free models. Uses the same agent and supports delegated tasks. |
| Mistral Vibe | The installer registers Mistral's official Vibe ACP executable. Vibe manages its own accounts, tools and model selection. |

## Install

Launch T3 Code once. Install Git, Node.js 22.16+ with npm, and [ripgrep](https://github.com/BurntSushi/ripgrep) for code search. For shell tools install PowerShell 7 at its default location on Windows. macOS and Linux use `/bin/sh`. Vibe needs [uv](https://docs.astral.sh/uv/getting-started/installation/) only when no working Vibe executable is available.

```sh
git clone https://github.com/jgt87/T3-ACP.git
cd T3-ACP
node register.mjs install
```

Press **Enter** at the prompt to install **all three** providers. To skip the prompt, use one of these commands from the checkout.

| Install | Windows, macOS or Linux | Windows PowerShell shortcut |
| --- | --- | --- |
| OpenRouter only | `node register.mjs install openrouter` | `.\setup.ps1 openrouter` |
| OpenRouter Free only | `node register.mjs install free` | `.\setup.ps1 free` |
| Mistral Vibe only | `node register.mjs install vibe` | `.\setup.ps1 vibe` |
| All three (default) | `node register.mjs install all` | `.\setup.ps1 all` |
| OpenRouter + Vibe (original pair) | `node register.mjs install both` | `.\setup.ps1 both` |

Installing one provider leaves other registrations unchanged. OpenRouter alone needs no Vibe installation or uv. Vibe alone needs no OpenRouter key. The standalone Windows ZIP contains only the OpenRouter agent.

Installation updates the selected entries in `~/.t3/userdata/settings.json` or the profile under `T3CODE_HOME`. Keep the checkout in place because T3 launches absolute paths.

![Original provider pair installed in a Windows test profile](docs/install.png)

### OpenRouter Free

Already have T3-ACP? From your checkout, run the following to add just the new entry.

```sh
git pull --ff-only
node register.mjs install free
```

Open the model picker in T3 Code on desktop or on a phone connected to the same host. Select **OpenRouter Free** to see only tool-capable text models whose IDs end in `:free` and whose advertised rates are all zero. **OpenRouter** still shows the full catalog. Both support delegation and share the hourly public catalog cache. Their saved sessions are separate.

#### Auto mode

Choose **OpenRouter Free → Auto · Best available · Free** in the model picker. To make it the default for new free sessions, set `OPENROUTER_MODEL=t3-auto:free` on this provider. Manual selections stay pinned. Use **usage** in the thread to see the last model Auto selected.

Auto checks for compatible tools, image inputs and reasoning settings. It ranks models by the highest reported 24-hour uptime of their available tool endpoints, breaking ties by [OpenRouter weekly token usage](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties). Popularity is a proxy for usage, not a coding benchmark. Missing health data ranks last. The public catalog and in-process endpoint metrics refresh on demand after one hour.

Before output begins, Auto can try up to three distinct free models on a rate limit or transient provider error. Failed candidates cool down for at least 30 seconds. Once a response starts, the model stays fixed for that turn, including tool calls. Automatic attempts can consume multiple free requests. Auto replaces the manual fallback list and never selects a paid model. Your existing routing and privacy restrictions still apply.

Auto is available in the source checkout and the Windows standalone executable starting with v1.2.0.

A shared `OPENROUTER_API_KEY` inherited by T3 or a terminal login works for both entries. If your key is set only in the original provider's settings, add it as a sensitive variable to **OpenRouter Free** too. The installer does not copy secrets between entries.

Paid and unpriced models are excluded, including configured fallbacks. Requests also set zero maximum rates for input, output, images and requests. If no eligible models are available, the free agent stops instead of switching to a paid model. Free endpoints may be rate-limited. This restriction applies to OpenRouter inference. External tools can still use billable services.

To remove only this entry, run `node register.mjs uninstall free`. For a standalone installation, remove the corresponding entry in T3 Code instead.

### Windows standalone executable

The [ACP Registry submission](https://github.com/agentclientprotocol/registry/pull/942) tracks the Windows x64 OpenRouter agent. You can install it directly from GitHub while the submission is under review.

Download the unsigned [Windows x64 ZIP](https://github.com/jgt87/T3-ACP/releases/latest/download/t3-openrouter-windows-x64.zip). Compare its SHA-256 with [SHA256SUMS.txt](https://github.com/jgt87/T3-ACP/releases/latest/download/SHA256SUMS.txt) before extracting it.

```powershell
Get-FileHash .\t3-openrouter-windows-x64.zip -Algorithm SHA256
```

In T3 Code, choose **Settings → Providers → Add provider → Set up manually → Run a local command**. Select the extracted `t3-openrouter.exe`. Version 1.1.0 and later can serve both entries from the same executable. Add each one separately.

| Display name | Arguments | Catalog |
| --- | --- | --- |
| OpenRouter | Leave blank | All eligible models |
| OpenRouter Free | `--free-only` | Verified free models only |

**The argument controls free-only mode.** Changing the display name alone does not filter models. To upgrade, close running agent sessions, replace the previous executable and run `.\t3-openrouter.exe --version` to check the version. Existing entries without arguments keep the full catalog. Node.js is bundled. Vibe remains a separate installation.

### Sign in

**OpenRouter** — In the provider's Environment variables, add [OPENROUTER_API_KEY](https://openrouter.ai/keys) and mark it sensitive. The agent also accepts an inherited variable. Alternatively run `node openrouter/agent.mjs --login` or `t3-openrouter.exe --login`. Terminal sign-in validates the key and saves it in plaintext in the user profile. The environment value takes precedence.

**Vibe** — Use the same Windows or Unix account as your editor. Setup probes PATH, uv and pipx locations, common directories and the previously registered command. To override discovery, set `VIBE_ACP_PATH` to an absolute executable path before installing. If needed, use T3's **Sign in** or run the matching `vibe` command. The installer leaves [Vibe configuration](https://docs.mistral.ai/vibe/code/cli/configuration) in `~/.vibe/config.toml` untouched.

## Use OpenRouter

### Paid Auto profiles

Select **OpenRouter** in T3 Code, then search for **Auto**. These profiles are opt-in. The existing default and the separate OpenRouter Free picker stay unchanged.

| Profile | Cost weight | Weekly popularity weight | Optional `OPENROUTER_MODEL` value |
| --- | ---: | ---: | --- |
| Auto · Cheapest · Paid | 90% | 10% | `t3-auto:cheapest` |
| Auto · Best Value · Paid | 40% | 60% | `t3-auto:value` |
| Auto · Popular · Paid | 0% | 100% | `t3-auto:popular` |

Auto starts with up to 30 paid tool models in [descending weekly token usage](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties), after vendor, price, capability and cooldown filters. It skips variant IDs containing a colon, missing or nonpositive text prices, and models with request fees. At least one active tool endpoint must report 95% or better uptime over the last day.

Popularity points decrease linearly from the first to the last eligible model. Cost points use the lowest blended price divided by each model's price, assuming 80% input and 20% output. Cheapest favors price within this shortlist. Popular ignores price when scoring, so it can select expensive models. Use `OPENROUTER_MAX_PRICE` to filter by advertised text rates.

Auto chooses at the start of each turn and may try up to two other eligible models before output begins. It replaces the manual fallback list and keeps the selected model through tool calls. Type `usage` to check the last selection. Standalone users need v1.2.0 or later.

### Manual selection

Start a supervised thread in a trusted folder. Try “Read AGENTS.md, show the Git status and propose a small test change.” File lists, text reads, Git summaries and literal searches are available without prompting. Exact replacements, full writes, shell commands and MCP calls request permission through ACP. Your client can approve automatically.

A label such as **Kimi K3.2 Flash · 1.05M · Paid $0.30/$1.20 per 1M** shows approximate context capacity and advertised input/output USD per million tokens. Actual charges vary. Free endpoints may throttle requests. The public catalog refreshes on the first new session after an hour and falls back to cached data offline. T3 currently ignores per-model icon metadata.

Type `credits` to check key and account balances or `usage` for current session spend. The agent also accepts `/credits` and `/usage` if the client forwards slash commands. The reasoning selector offers auto, low, medium and high. Model support varies. For screenshots, select a vision model. The agent accepts PNG, JPEG, GIF and WebP.

### Optional environment settings

Use comma-separated values for lists. Changes apply when the agent restarts.

| Variable | Effect |
| --- | --- |
| `OPENROUTER_MODEL` | Preferred catalog ID. Defaults favor free models. If filters select only paid models the first matching model may be paid. |
| `OPENROUTER_VENDORS` | Model ID prefixes such as `anthropic,google`. |
| `OPENROUTER_CAPABILITIES` | Require all listed input modalities or parameters, for example `image,reasoning`. |
| `OPENROUTER_MAX_PRICE` | Maximum advertised USD per million for both input and output. Use `0` for zero text rates. |
| `OPENROUTER_FALLBACKS` | Up to two alternative model IDs from the filtered catalog. These can incur charges. |
| `OPENROUTER_PROVIDERS` | Preferred hosting providers in order. Set `OPENROUTER_STRICT_PROVIDERS=1` to restrict the list. |
| `OPENROUTER_ZDR`, `OPENROUTER_DENY_DATA` | Set either to `1` to request zero-retention routing or deny data collection. See [OpenRouter routing](https://openrouter.ai/docs/guides/routing/provider-selection). |
| `OPENROUTER_CACHE` | Set to `1` for an ephemeral Anthropic system prompt cache marker. [Provider eligibility](https://openrouter.ai/docs/guides/best-practices/prompt-caching) varies. |
| `OPENROUTER_SESSION_USD` | Estimated per-session budget. The agent checks published rates and reported spend before each request and limits output where possible. Use an account-side key limit for a hard cap. |

The SDK retries eligible transient errors twice. The agent limits each turn to 24 model steps, files to 1 MiB and tool output to 40,000 characters. It reads root instructions on session creation and nested instructions during file reads. Older turns are compacted into excerpts near the estimated context limit. This loses detail. Very large single turns can still exceed the context window.

### Privacy and storage

Only use trusted workspaces and MCP servers. The agent connects to servers passed by the ACP client over stdio, HTTP or SSE. Starting a local MCP server runs code before tool approval. Shell commands run as your account and can access files outside the workspace. Model requests may include file contents, Git state, images and tool results. Review [security guidance](SECURITY.md).

Sessions can be listed and reloaded in their original workspace. Local transcripts, including tool results and images, and the optional terminal key are stored in plaintext under `%LOCALAPPDATA%/T3-ACP-private` on Windows or `~/T3-ACP-private` elsewhere. Remote routing preferences do not change local storage.

## Maintain the installation

```sh
node register.mjs doctor
node register.mjs update
node register.mjs uninstall vibe
node register.mjs restore 1234567890123.json
```

![Example diagnostic output on Windows](docs/doctor.png)

Update pulls fast-forward changes and reinstalls registered providers. Omit the uninstall target to unregister all three. Before a settings change the installer saves a full profile settings copy in `userdata/t3-acp-backups`. Use the printed filename to restore only the T3-ACP provider entries. Keep backups private. Uninstall leaves the checkout, Vibe profile, stored sessions, credentials and backups in place.

If a provider stops launching after a move, rerun setup. If discovery fails, run the diagnostic command and check the printed executable, T3 profile and required programs. For HTTP 429 responses try another model or wait for the rate limit to reset.

[Development and tests](CONTRIBUTING.md) · [Changes](CHANGELOG.md) · [Report a vulnerability](SECURITY.md)

Independent community project. The upstream Vibe application and bundled dependencies retain their respective licenses.
