# Session handoff (resume here)

Last session: 2026-12-12 (M9).

## State

- Repo: public at `github.com/auuruum/copy-without-background`. Work goes through PRs into `main`, and CI must be green.
- Milestones: **M0–M8 merged**. **M9 on branch `feat/m9-release` (PR #8).** Next: M10.
- M9: release workflow (`.github/workflows/release.yml`), `pnpm sign:firefox`, `check:licenses`, `check:size`, Firefox `update_url` → `updates.json` in the latest release, README/PRIVACY/CHANGELOG/AMO reviewer notes, benchmarks. Details are in DECISIONS M9.
- AMO credentials are in `.env` (gitignored). `0.0.1` is signed unlisted on AMO (test version, not released): `artifacts/copy-without-background-0.0.1.xpi`. A normal install keeps `<all_urls>`.
- Firefox benchmark/e2e harness over WebDriver BiDi: `.cache/bench/firefox.mjs` (gitignored, see DECISIONS M9 for how it works). Chromium: `.cache/bench/chromium.mjs [helium path]`.
- Local model cache `.cache/models/` (gitignored):
  - `isnet-general-use.onnx` (fp32, rembg) sha256 `60920e99…0d964a`
  - `isnet-general-use-fp16.onnx` sha256 `0c086628…8731c1` (with the MaxPool fix)
  - `birefnet-lite-fp16.onnx` sha256 `d39b897c…fec402`

## Owner decisions

- BiRefNet-lite dropped from v1 (owner, 2026-12-10); see DECISIONS.
- 2026-12-12: v0.1.0 ships through GitHub Releases only (signed unlisted `.xpi` + Load-unpacked zip). AMO listing and Chrome Web Store are in TODO.

## Next steps (in order)

1. Merge PR #8 once CI is green.
2. M10 (AMO secrets are set in the repo since 2026-12-12; if the publish step fails after signing, the `.xpi` is in the run's `signed-xpi` artifact): move CHANGELOG `[Unreleased]` → `[0.1.0]`, bump `package.json` to `0.1.0`, tag `v0.1.0`. The release workflow signs on AMO only if the repo secrets `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` exist; otherwise run `pnpm sign:firefox` locally, then `pnpm release:assets`, `gh release upload v0.1.0 artifacts/*.xpi artifacts/updates.json` and `gh release edit v0.1.0 --notes-file artifacts/release-notes.md` (the CI notes say the signed `.xpi` isn't available).
3. After the release: check that Firefox picks up an update through `updates.json` (needs a second version), then STOP 3 (handoff report, PROMPT Part 7).
4. Known issue to look at: Chromium WASM ~3× slower after a model reload (TODO.md).

## How to recreate the spikes (`/tmp/cwb-spike`, lost on reboot)

- `npm i onnxruntime-web@1.31.1 web-ext@10.9.0 playwright@1.65.2`.
- Copy the ORT `.mjs`/`.wasm` files and the models into the extension dirs. Don't use symlinks: `fetch` fails with AbortError (hardlinks are fine).
- Report server: Node HTTP on 127.0.0.1:8765 with CORS and CORP headers. It appends POST bodies to `report.log`. Run it with `hc run --bg --name probe-server node server.mjs`.
- Probe: `bg.html` → `probe.js` reads `config.json` and spawns a module `worker.js` per config (build/model/ep). It posts the results to the server.
- Firefox: in `ff/` run `web-ext run --no-reload --firefox=/usr/bin/firefox --no-input --arg=--headless --pref dom.webgpu.enabled=true`. The manifest uses `background.page`.
- Chromium: run `node cr-run.mjs '' cfg.json` (headless Playwright Chromium, CPU only). For WebGPU in Helium, run `node cr-run.mjs /usr/bin/helium-browser cfg.json` (headed). The `cr/` manifest has the SW, the offscreen doc (reason `WORKERS`) and COEP/COOP.
- Don't `pkill -f` a pattern that appears in your own command line: it kills the shell.

## Owner notes

- Visible browser windows go on the **left monitor**: Hyprland output `HDMI-A-1`, workspace 7. Move them with
  `HYPRLAND_INSTANCE_SIGNATURE=$(ls -t /run/user/$(id -u)/hypr/ | head -1) hyprctl dispatch movetoworkspacesilent 7,pid:<pid>`.
  Prefer headless runs where possible.
- The owner has limited usage: keep tool output terse and avoid long exploratory runs.
