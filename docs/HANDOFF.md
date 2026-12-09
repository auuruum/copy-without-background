# Session handoff (resume here)

Last session: 2026-12-10. Stopped early at the owner's request (usage limits).

## State
- Repo: local only (no GitHub repo yet, STOP 1 not reached). `main` has one commit: the bare scaffold.
- Branch `docs/verify-assumptions` (not merged): `docs/DECISIONS.md` (M0 log), this file, `scripts/models/convert-isnet.py`.
- Milestone: **M0 in progress.** Nothing from M1+ exists yet (no WXT project, no package deps).
- Local model cache `.cache/models/` (gitignored):
  - `isnet-general-use.onnx` (fp32, rembg) sha256 `60920e99…0d964a`
  - `isnet-general-use-fp16.onnx` sha256 `d8b20766…177807`. **Will change** if the MaxPool fix below is added to the conversion script.
  - `birefnet-lite-fp16.onnx` sha256 `d39b897c…fec402`

## Next steps (in order)
1. Fix ISNet on WebGPU: in `convert-isnet.py`, rewrite `MaxPool(ceil_mode=1)` as `Pad(-inf)` + `MaxPool(ceil_mode=0)`. Re-verify with Python ORT (fp16 vs fp32) and then in Firefox WebGPU. Alternatively try `onnxruntime-web/webgpu`.
2. Run the Chromium ORT spike (offscreen doc; WASM multi-thread in Playwright Chromium; WebGPU in Helium). Check whether BiRefNet's `[Cast] … called recursively` WebGPU error also happens on Chromium.
3. Close the remaining OPEN items in `docs/DECISIONS.md`, merge `docs/verify-assumptions`, and start M1.

## How to recreate the spikes (`/tmp/cwb-spike`, lost on reboot)
- Report server: a tiny Node HTTP server on 127.0.0.1:8765 that logs POST /report bodies. Run it with `hc run --bg --name probe-server node server.mjs`.
- Firefox: `web-ext run --no-reload --firefox=/usr/bin/firefox --no-input --arg=--headless --pref dom.webgpu.enabled=true` in an extension dir with an MV3 `background.page` that loads a module script. That script imports `ort.bundle.min.mjs`, sets `ort.env.wasm.wasmPaths = { wasm: <url of ort-wasm-simd-threaded.jsep.wasm> }`, and times `InferenceSession.create` + `run`. Copy the model files into the extension dir: symlinks make `fetch` fail with AbortError.
- Chromium: Playwright `chromium.launchPersistentContext('', { channel: 'chromium', args: ['--load-extension=…'] })`. Helium: `executablePath: '/usr/bin/helium-browser'`, headed (for WebGPU). The offscreen doc reports back via `chrome.runtime.sendMessage` → a SW global → `sw.evaluate()`.

## Owner notes
- Visible browser windows go on the **left monitor**: Hyprland output `HDMI-A-1`, workspace 7. Move them with
  `HYPRLAND_INSTANCE_SIGNATURE=$(ls -t /run/user/$(id -u)/hypr/ | head -1) hyprctl dispatch movetoworkspacesilent 7,pid:<pid>`.
  Prefer headless runs where possible.
- The owner has limited usage: keep tool output terse and avoid long exploratory runs.
