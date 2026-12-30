# Contributing

Open an issue describing the use case or defect. Keep patches focused and include a regression test for behavior changes. Use synthetic data and a temporary T3CODE_HOME when exercising setup. Follow [SECURITY.md](SECURITY.md) for private reports.

## Test

Install Node 22.16 or newer, Git, ripgrep and PowerShell 7 on Windows. Run from the repository root.

```sh
npm ci --prefix openrouter --ignore-scripts
node --test register.test.mjs vibe.test.mjs
npm test --prefix openrouter
node openrouter/smoke.mjs
node openrouter/smoke.mjs --live --edit
node openrouter/smoke.mjs --vibe
```

The OpenRouter smoke test reads a shell credential, loads the public catalog, selects a model and reloads a temporary workspace session. The live test uses a free model, sends a random marker and approves only a matching write to output.txt. The Vibe check needs an authenticated registered Vibe installation. CI uses a placeholder key and never requests inference.

## Build the standalone agent

Use Node 26.12.1 and run `node openrouter/build.mjs` to create the native executable and notices for the current host. Set ACP_BINARY to the absolute output path and rerun the smoke test. Include NOTICE.txt in distributed archives. The source installer works independently of the standalone package.
