# Testing

## Automated

| Suite                      | Command             | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit (Vitest)              | `pnpm test`         | the job queue (order, cancel queued/running, auto-hide, copy fallback, per-tab rows, CPU estimate), error-message mapping, resampling, tensor pre/post-processing, the engine (lazy load, idle unload, queueing, crash recovery, stages), srcset parsing and selection, filename derivation and sanitizing, box blur, and blur-fusion decontamination (synthetic matte, parity with the paper's reference code)                                                                                                                                                                                                              |
| Golden                     | `pnpm test:golden`  | the TS pipeline with onnxruntime-node vs rembg reference masks (IoU ≥ 0.98), and fp16 vs fp32                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| E2E (Playwright, Chromium) | `pnpm test:e2e`     | the context menu registers; ISNet in the offscreen doc (WASM ×4, IoU vs rembg, warm reuse, idle → document closed); acquisition from same-origin, cross-origin, srcset, `data:`, `blob:`, Referer-protected and iframe sources, plus SVG rejection; **copy** → clipboard read back as an RGBA PNG (opaque subject, transparent corner); **download** → real filename, uniquified `(1)`, 6000×4000; **UI** → 3 queued downloads with one cancelled from the toast, CPU line, auto-hide; cancelling a running job; copy-failed → Click to copy; popup settings persist; `UPDATE_SCREENSHOTS=1` regenerates `docs/screenshots/` |
| Firefox build              | `pnpm lint:firefox` | `web-ext lint`: 0 errors (3 expected warnings, see DECISIONS M3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

The e2e fixture launches Chromium with a temporary profile whose download directory is preset, and resets Playwright's download interception (`Browser.setDownloadBehavior: default`). Under Playwright's interception, Chromium ignores the extension's `filename`.

## Recorded dev runs (Firefox 161, Linux/Wayland)

Headless and headed `web-ext run` probes driving `cwbDebug` (see `docs/HANDOFF.md`):

- **2026-12-10, engine (M3):** WebGPU (`dom.webgpu.enabled`), load 0.46 s, inference 0.22–0.26 s. Force CPU → wasm ×1, 12.5 s. The keepalive holds the event page while the model is loaded.
- **2026-12-10, acquisition (M4):** all fixture cases pass, as in Chromium.
- **2026-12-10, 6000×4000 (M5):** WebGPU, ~4.4 s total, RGBA PNG at full size.
- **2026-12-10, outputs (M6), headed:**
  - **Download:** `hotlink-no-bg.png`, then `hotlink-no-bg(1).png`. Firefox uniquifies without a space.
  - **Copy:** `clipboard.setImageData`. `wl-paste -l` offers `image/png`, a 640×480 RGBA image with alpha 255 on the subject and 0 in the corner. Transparency survives in the system clipboard.

## Manual checklist (owner, Firefox 161 + Helium)

- [ ] Right-click an image → **Remove background ▸ Copy without background** → paste into GIMP, Krita, LibreOffice and a chat app. Is transparency kept?
- [ ] **Download without background**, with "Ask where to save" off (silent → Downloads) and on (Save As dialog). Cancel the dialog once.
- [ ] Download the same image twice: the second file is uniquified.
- [ ] Firefox: an image inside an iframe and an image with `srcset` (exercises `targetElementId`).
- [ ] Queue several images, then cancel one queued and one running (M7).
- [ ] Force CPU: the toast shows the CPU warning line (M7).
- [ ] A restricted page (`about:addons`, the PDF viewer, Chrome Web Store) → badge fallback (M7).
- [ ] A hotlink-protected site.
- [ ] Chromium: start a copy, switch tabs before it finishes → the [Click to copy] / [Download instead] fallback (M7).
