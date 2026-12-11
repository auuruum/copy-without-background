# Session handoff (resume here)

Last session: 2026-12-12.

## State

- Repo: public at `github.com/auuruum/copy-without-background`. Work goes through PRs into `main`, and CI must be green.
- Milestones: **M0–M7 done** (STOP 1 done). **M8 on branch `feat/hardening`** (all checks green locally, PR not opened yet). Next: M9.
- M8 (hardening): error codes for every failure path, cancel-wins, keepalive while jobs run, navigation, tab close and extension reload mid-job, toast focus and Escape, and a 20-image soak test. Details are in DECISIONS M8.
- M7 (UI): the background job queue, the in-page toast (`/toast.js`, shadow DOM), the badge fallback, the copy fallback (toast and popup), and the popup. Details are in DECISIONS M7. Screenshots are in `docs/screenshots/` (regenerate with `UPDATE_SCREENSHOTS=1 pnpm exec playwright test e2e/ui.spec.ts`).
- Not verified yet: the Firefox toast and badge at runtime (there's no Playwright support), the Chromium WebGPU enable steps, and Firefox signed-install host permissions (needs M9 signing).
- Local model cache `.cache/models/` (gitignored):
  - `isnet-general-use.onnx` (fp32, rembg) sha256 `60920e99…0d964a`
  - `isnet-general-use-fp16.onnx` sha256 `0c086628…8731c1` (with the MaxPool fix)
  - `birefnet-lite-fp16.onnx` sha256 `d39b897c…fec402`

## Owner decisions

- BiRefNet-lite dropped from v1 (owner, 2026-12-10); see DECISIONS.

## Next steps (in order)

1. Open the M8 PR and merge it when CI is green. The owner still has to check the Firefox toast, badge and extension reload by hand (manual checklist in TESTING).
2. → M9 (CI license check, AMO size, sources zip, Firefox host permissions on a signed install) → STOP 2 → M10 → STOP 3.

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
