$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
  npm ci --prefix openrouter --ignore-scripts
  if ($LASTEXITCODE) { throw 'npm install failed' }
  node register.mjs --install
  if ($LASTEXITCODE) { throw 'Registration failed' }
} finally { Pop-Location }
