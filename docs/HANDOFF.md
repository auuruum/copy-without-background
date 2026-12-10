# Session handoff (resume here)

Last session: 2026-12-10 (second session).

## State

- Repo: local only (no GitHub repo yet, STOP 1 not reached). `main` has one commit: the bare scaffold.
- Branch `docs/verify-assumptions` (not merged): `docs/DECISIONS.md` (M0 log), this file, `scripts/models/convert-isnet.py`.
- Milestones: **M0–M5 done.** STOP 1 is done: the public repo, release `models-v1` and CI are green. Next: M6.
- Done this session:
  - ISNet WebGPU fixed: the conversion script clears MaxPool `ceil_mode`, which is a provable no-op at 1024².
  - Ran the inference spike in Firefox, Chromium and Helium; timings are in DECISIONS.
  - Picked the ORT build: JSEP.
- Local model cache `.cache/models/` (gitignored):
  - `isnet-general-use.onnx` (fp32, rembg) sha256 `60920e99…0d964a`
  - `isnet-general-use-fp16.onnx` sha256 `0c086628…8731c1` (with the MaxPool fix)
  - `birefnet-lite-fp16.onnx` sha256 `d39b897c…fec402`

## Owner decisions

- BiRefNet-lite dropped from v1 (owner, 2026-12-10); see DECISIONS.

## Next steps (in order)

1. **M6**: outputs. Copy: Firefox `clipboard.setImageData`; Chromium in-page `ClipboardItem` plus the fallback. Download: blob URL lifecycle, Save As, uniquify. Wire the menu click to `withImage` → host `process`. Verify the clipboard.
2. → M7 (verify Firefox signed-install host permissions) → M8 → M9 (CI license check, AMO size, sources zip) → STOP 2 → M10 → STOP 3.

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
