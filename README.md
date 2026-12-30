# T3-ACP

Use **OpenRouter** and **Mistral Vibe** as coding agents in [T3 Code](https://github.com/pingdotgg/t3code) on Windows. One PowerShell script registers both as local [Agent Client Protocol](https://agentclientprotocol.com/) (ACP) providers. You can keep updating T3 Code independently.

| Provider | What runs on your PC | What you need |
| --- | --- | --- |
| OpenRouter | A Node.js agent that calls OpenRouter directly, streams responses, discovers tool-capable models, and reports usage and cost when available | An [OpenRouter API key](https://openrouter.ai/keys) |
| Mistral Vibe | Mistral's official `vibe-acp.exe`, using your existing Vibe profile | A [Mistral Vibe sign-in](https://docs.mistral.ai/vibe/code/cli) |

Setup registers both providers. You can sign in to just the one you want to use. OpenRouter works without OpenCode or Claude Code.

## Quick start

1. Install Git, [Node.js](https://nodejs.org/) 22.16 or newer with npm, and [PowerShell 7](https://github.com/PowerShell/PowerShell) in its default Windows location.
2. Launch T3 Code once to create your profile. If you have no working `vibe-acp.exe`, install [uv](https://docs.astral.sh/uv/getting-started/installation/) for the fallback installation.
3. In PowerShell, run these commands from the parent directory where you want to keep the project.

```powershell
git clone https://github.com/jgt87/T3-ACP.git
Set-Location T3-ACP
.\setup.ps1
```

Setup installs the locked Node dependencies and prints the Vibe executable it selected. It updates `providerInstances` in `%USERPROFILE%\.t3\userdata\settings.json`, respecting `T3CODE_HOME` if set. It leaves the T3 Code application and Vibe configuration files untouched.

**Keep the checkout in place.** T3 Code launches the providers by absolute path. Open **Settings → Providers** and look for **OpenRouter** and **Mistral Vibe**.

## Connect OpenRouter

1. In **Settings → Providers → OpenRouter**, add `OPENROUTER_API_KEY` under **Environment variables** and mark it **Sensitive**. You can skip this if T3 Code already inherits the key.
2. Start a new thread, choose **OpenRouter**, and select a model. The agent prefers a free model by default. Free endpoints may rate-limit requests. Paid models charge your OpenRouter account.
3. Try asking the agent to list the files in a test folder and summarize its README.

To set a preferred initial model, add `OPENROUTER_MODEL` with an exact model ID from the tool-capable catalog. If the ID is unavailable, the agent falls back to a free model.

### Reading the model picker

`MoonshotAI · Kimi K3.2 Flash · 1.05M · Paid $0.30/$1.20 per 1M` means about 1.05 million tokens of context, with input at $0.30 and output at $1.20 per million tokens. These are advertised text rates. Routing, caching, and additional charges can affect your bill. Free models show `Free`. Missing or dynamic rates show `Variable pricing`.

The agent caches public model data in `%LOCALAPPDATA%\T3-ACP\models-v1.json` across launches. The first catalog request after one hour refreshes it. There is no background polling. If OpenRouter is unreachable, the agent reuses the last successful catalog or offers the free router on a first run. Existing sessions keep their catalog until reopened.

Model options include vendor names and OpenRouter-hosted brand icon URLs in ACP `_meta`. Unknown brands use the OpenRouter icon. T3 Code currently displays a single provider icon for local ACP models and ignores these per-model URLs.

## Connect Mistral Vibe

If you use Vibe in VS Code, run setup under the same Windows account. Vibe normally reads [your user configuration](https://docs.mistral.ai/vibe/code/cli/configuration) from `%USERPROFILE%\.vibe\config.toml`. Project settings and environment differences can affect which configuration applies.

Setup checks `PATH`, uv and pipx directories, common user locations, and the previously registered executable. It runs `vibe-acp --version` to validate candidates. If none works, uv installs the pinned Python dependencies into this checkout's `.venv`.

To select a specific installation, set an absolute path in the current PowerShell session and rerun setup.

```powershell
$env:VIBE_ACP_PATH = 'C:\path to Vibe\vibe-acp.exe'
.\setup.ps1
```

An invalid override stops setup. To return to automatic discovery, run `Remove-Item Env:VIBE_ACP_PATH` and rerun setup. If Vibe requests authentication, choose **Sign in** in T3 Code or run the `vibe.exe` next to the selected executable.

## Permissions and limits

> [!IMPORTANT]
> Start in **Supervised** mode in a trusted workspace. The OpenRouter agent can list directories and read workspace text files without prompting. File contents and tool output can reach the selected model. Keep secrets outside the workspace.

OpenRouter requests ACP permission before writing files or running PowerShell. T3 Code may approve automatically depending on your settings. Approved commands run as your Windows account and can access files outside the workspace. Vibe manages its own tools and permissions.

The OpenRouter agent accepts text and embedded text context. It keeps conversation history in memory, with no native session reload or automatic compaction. Start a new thread when the context fills. Each prompt allows 24 model steps. Tool output is capped at 40,000 characters.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Setup cannot find `settings.json` | Open T3 Code and check that your shell uses the same profile and `T3CODE_HOME`. |
| Vibe is installed but setup asks for uv | Check `Get-Command vibe-acp.exe` or set `VIBE_ACP_PATH` to the executable used by your editor. |
| OpenRouter returns HTTP 429 | Choose another model or wait for the rate limit to reset. |
| The provider stopped launching after a move | Rerun setup from the new checkout to refresh the registered paths. |

## Update or remove

Run these commands in the checkout to update both integrations.

```powershell
git pull --ff-only
.\setup.ps1
```

To remove a provider, delete its entry in **Settings → Providers**. Once both entries are removed, you can delete the checkout. An external Vibe installation and your user profile remain in place.

## Development checks

Run the offline tests after setup.

```powershell
node --test vibe.test.mjs
npm test --prefix openrouter
```

The following checks use the credentials available to your shell. The first loads the OpenRouter catalog. The second requires a free model and sends a random marker from a temporary folder, approving only a matching write to `output.txt`. The last opens a session with the registered Vibe executable without sending a model prompt.

```powershell
node openrouter/smoke.mjs
node openrouter/smoke.mjs --live --edit
node openrouter/smoke.mjs --vibe
```

Never commit credentials, user profiles, or local settings. This is an independent community project.
