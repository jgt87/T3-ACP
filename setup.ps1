param([ValidateSet("openrouter","vibe","both","free","all")][string]$Provider)
$ErrorActionPreference = 'Stop'
if (!(Get-Command node -ErrorAction SilentlyContinue)) { throw "Install Node.js 22.16+ and npm first" }
$entry = Join-Path $PSScriptRoot 'register.mjs'
if ($Provider) { node $entry install $Provider } else { node $entry install }
if ($LASTEXITCODE) { throw 'T3-ACP setup failed' }
