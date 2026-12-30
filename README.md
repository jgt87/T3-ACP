# T3-ACP

Two local ACP providers for T3 Code on Windows. The desktop app can update independently. Keep this checkout in place because T3 launches absolute paths.

* **OpenRouter** runs the Node agent in openrouter/. It connects directly to OpenRouter, streams text and available reasoning, reports usage and cost when supplied, and discovers text models that advertise tool support. Use the model picker to switch models. The default prefers free Nemotron Lightning. Free endpoints may throttle requests. Paid selections bill your OpenRouter account.
* **Mistral Vibe** uses Mistral's official vibe-acp executable from an existing installation when available. See [Mistral setup](https://docs.mistral.ai/vibe/code/cli). Its model, authentication, and permission behavior come from Vibe.

## Install

Use Node.js 22.16+ (tested with 26), npm, PowerShell 7 in its default Windows location and an initialized T3 Code profile. Run from this directory in PowerShell.

    ./setup.ps1

Setup checks PATH, uv and pipx bin directories, common user install locations, and the previously registered Vibe executable. It verifies candidates with vibe-acp --version and prints the selected path. If none works, setup uses uv to install a pinned copy in .venv. Only this fallback requires uv. Setup leaves your Vibe profile and TOML files untouched.

If VS Code uses a custom installation, specify its absolute executable path before running setup. An invalid override stops setup. The selected path is saved in T3.

    $env:VIBE_ACP_PATH = "C:\path to Vibe\vibe-acp.exe"
    ./setup.ps1

Setup installs OpenRouter dependencies and adds two local providers in the current T3 profile. Run node register.mjs to refresh paths after moving the project and reinstalling dependencies. Remove either instance in T3 Settings → Providers. Pull changes with git pull --ff-only and rerun setup when dependencies change.

Set OPENROUTER_API_KEY in the OpenRouter provider's sensitive environment variables or the environment T3 inherits. OPENROUTER_MODEL optionally selects the initial model by exact catalog ID. Authenticate Vibe separately through T3's Sign in or run the vibe.exe alongside the selected vibe-acp.exe and follow Mistral's setup. Never commit credentials or profile files.

## Permissions and limits

Use supervised mode in trusted workspaces. The OpenRouter agent can list directories and read UTF-8 files within the workspace without prompting. File contents and tool output can go to the selected model. Keep secrets outside the workspace. Writes and PowerShell commands request ACP permission. T3 may automatically approve them depending on your settings. PowerShell runs as your account and can access files outside the workspace. This is not a sandbox.

OpenRouter supports text and embedded text context. History is in process memory with no native session reload or automatic compaction. Start a new thread when the model context fills. There is a 24-step limit per prompt. Tool output is capped at 40,000 characters. Model availability, context sizes and tool behavior vary by endpoint.

## Checks

    node --test vibe.test.mjs
    npm test --prefix openrouter
    node openrouter/smoke.mjs
    node openrouter/smoke.mjs --live --edit
    node openrouter/smoke.mjs --vibe

The live test requires a free model, sends a random marker from a temporary folder, and approves only a matching write to output.txt. The Vibe check opens a session without sending a model prompt.
