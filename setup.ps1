$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
  npm ci --prefix openrouter --ignore-scripts
  if ($LASTEXITCODE) { throw 'npm install failed' }
  if (!(Test-Path .venv/Scripts/python.exe)) {
    uv venv --python 3.13 .venv
    if ($LASTEXITCODE) { throw 'Python setup failed' }
  }
  uv pip install --python .venv/Scripts/python.exe -r requirements.txt
  if ($LASTEXITCODE) { throw 'Vibe install failed' }
  node register.mjs
  if ($LASTEXITCODE) { throw 'Registration failed' }
} finally { Pop-Location }
