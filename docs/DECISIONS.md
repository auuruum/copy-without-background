# Decisions and verified assumptions

Each entry: decision or finding, reason/evidence, rejected alternatives.
Status tags for Part 3 `[verify]` items: **CONFIRMED**, **CORRECTED**, **OPEN**.

## M0: Verification log (started 2026-12-10)

### Tool versions (npm registry, 2026-12-10)

| Package | Version | License | Notes |
|---|---|---|---|
| wxt | 0.21.5 | MIT | |
| onnxruntime-web / -node | 1.31.1 | MIT | |
| @playwright/test | 1.65.2 | Apache-2.0 | bundled Chromium is 159 (`HeadlessChrome/159`) |
| web-ext | 10.9.0 | **MPL-2.0** | dev-only tool, never shipped. License check must be strict for prod deps and allow MPL-2.0 for listed dev tools |
| typescript | 7.0.2 | Apache-2.0 | |
| vitest | 5.1.2 | MIT | |
| oxlint | 1.97.0 | MIT | |
| prettier | 3.10.2 | MIT | |
| license-checker-rseidelsohn | 5.0.1 | BSD-3-Clause | |

Rejected: `sharp` for icon export (its prebuilt libvips binary is LGPL-3.0). Plan: render the SVG with Playwright Chromium (already a dev dep) and screenshot each size.

### onnxruntime-web build to ship — CONFIRMED / CORRECTED

Evidence: inspected `onnxruntime-web@1.31.1` `dist/` and `lib/wasm/wasm-utils-import.ts`.

- Default export (`onnxruntime-web`, `ort.bundle.min.mjs`) is the **JSEP** build: one binary `ort-wasm-simd-threaded.jsep.wasm` (29.5 MB) serves both the `webgpu` and `wasm` EPs.
- `onnxruntime-web/webgpu` is the newer native WebGPU EP (`ort-wasm-simd-threaded.asyncify.wasm`, 28.7 MB).
- `onnxruntime-web/jspi` uses `…jspi.wasm` (17.9 MB) and needs JSPI in the browser.
- Plain WASM only: `ort-wasm-simd-threaded.wasm` (14.8 MB).
- Size budget estimate (~27 MB for ORT) holds: ship exactly one of these binaries.
- **OPEN**: which build to ship depends on the WebGPU kernel issue below.

### ISNet weights and fp16 conversion — CORRECTED

- rembg `v0.0.0` `isnet-general-use.onnx`: 178,648,008 bytes, sha256 `60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a`, md5 `fc16ebd8b0c10d971d3513d564d01e29` (matches rembg 2.0.91's pinned md5).
- Graph: opset 13, input `input_image` f32 `[1,3,1024,1024]`, 12 outputs, first is `output_image` f32 `[1,1,1024,1024]`. The graph **already ends in Sigmoid**. Fetch only `output_image` at run time.
- **`onnxconverter-common` 1.16.0 `keep_io_types=True` produces an invalid graph**: ORT rejects it with `Type parameter (T) of Optype (Conv) bound to different types … (/side1/Conv)`. `Resize` is on its default block list and the cast insertion around it is wrong. Removing `Resize` from the block list fails too.
- **Fix used:** `onnxruntime.transformers.float16.convert_float_to_float16(keep_io_types=True)` (onnxruntime 1.23.2) plus a topological sort, because the converter appends its input-cast node at the end and `onnx.checker` rejects that. The result has 238 fp16 initializers and 13 Casts, and is deterministic: 90,648,790 bytes, sha256 `d8b207660fe839d41c95566ecc977ceb00b4665c1058df78ca788f4bd9177807`. On ORT CPU (Python), max |fp16 − fp32| on `output_image` is 7.5e-5 for a random input.
- Script: `scripts/models/convert-isnet.py` (`uv run`, PEP 723).

### rembg reference I/O (rembg 2.0.91 source) — CONFIRMED with one correction

- `BaseSession.normalize`: `img.convert("RGB").resize((1024,1024), LANCZOS)`. Then **divide by `max(pixels.max(), 1e-6)`, the max of the resized image over all channels, not by 255**. Then `(x - mean) / std` per channel, NCHW float32.
- ISNet (`dis_general_use.py`): mean (0.5,0.5,0.5), std (1,1,1); `outputs[0][:,0,:,:]` → min-max → uint8 → LANCZOS resize back to the original size. CONFIRMED.
- BiRefNet (`birefnet_general.py`): ImageNet mean/std, 1024×1024, **applies sigmoid in Python**, then min-max.

### BiRefNet-lite — CONFIRMED

- `onnx-community/BiRefNet_lite-ONNX`, license `mit` (HF API). Pinned commit `de15b22ba131738a16dff04aab8bdf8dc32e3ac1`.
- URL: `https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx/model_fp16.onnx`
- 114,538,221 bytes, sha256 `d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402` (downloaded and hashed locally; matches HF `x-linked-etag`).
- Graph: opset 17, IO f32 `[1,3,1024,1024]` → `[1,1,1024,1024]`. The last op is **Conv, so the output is logits and we must apply sigmoid**.
- The HF CDN redirect target sends `access-control-allow-origin: *`.

### Firefox 161.0.1 (Linux) capabilities — spike, MV3 background page + Worker

Probe extension installed temporarily via `web-ext run` (profile is fresh each time).

- **WebGPU is OFF by default on Linux.** `navigator.gpu` is undefined in the background page and in a Worker. With `dom.webgpu.enabled=true` (about:config), `navigator.gpu` works in **both the background page and a dedicated Worker** (also headless). The adapter has `shader-f16` (RTX 4060). → The "how to enable WebGPU" text for Firefox on Linux: about:config → `dom.webgpu.enabled` = true, restart. **OPEN**: check whether `gfx.webgpu.ignore-blocklist` is needed on other GPUs, and the current Mozilla docs.
- **`crossOriginIsolated` is false and `SharedArrayBuffer` is undefined** in the background page, even with the `cross_origin_embedder_policy`/`cross_origin_opener_policy` manifest keys. → Firefox runs WASM with `numThreads = 1`. CORRECTED.
- `browser.offscreen` is undefined (CONFIRMED). `browser.clipboard.setImageData` is a function (CONFIRMED). `browser.menus.getTargetElement` is a function (CONFIRMED).
- `permissions.contains({origins:['<all_urls>']})` is true for a temporary install. **OPEN**: check a normal signed install. My understanding is that Firefox ≥127 grants MV3 host permissions at install and the user can revoke them later. Planned anyway: a popup banner plus a toast message with `permissions.request` when access is missing.
- ORT 1.31.1 JSEP build in the Firefox background page (module script):
  - **WASM, 1 thread, ISNet fp16: ~7.9 s per inference** (7865 / 8020 ms), session create 258 ms. Works.
  - **WebGPU (JSEP) ISNet fp16 FAILS**: `ceil_mode output-shape is computed, but ceil_mode kernel execution (padding) is not yet implemented in the WebGPU MaxPool kernel`. ISNet uses `MaxPool ceil_mode=1`. Fix options, to evaluate next:
    (a) rewrite the graph in `convert-isnet.py`: replace `ceil_mode=1` MaxPool with an explicit `Pad`(-inf) + `ceil_mode=0` MaxPool (exactly equivalent);
    (b) ship `onnxruntime-web/webgpu` (native WebGPU EP) instead of JSEP and test it.
    Option (a) is preferred because it is deterministic and EP-independent.
  - **WebGPU (JSEP) BiRefNet-lite fp16 FAILS** in Firefox: `kernel "[Cast] graph_input_cast0" is not allowed to be called recursively`. Not yet tested on Chromium; it may be specific to Firefox's WebGPU. OPEN.

### Chromium capabilities — spike, MV3 service worker + offscreen document + Worker

- Playwright bundled Chromium 159 (headless, `channel: 'chromium'`) and Helium 0.22.7.1 (Chromium 158), extension loaded with `--load-extension`.
- **Offscreen document is `crossOriginIsolated` with SAB** when the manifest has `cross_origin_embedder_policy: require-corp` + `cross_origin_opener_policy: same-origin`. A Worker inside it is too. → multi-threaded WASM is possible on Chromium. CONFIRMED.
- **Helium (Linux, NVIDIA): WebGPU adapter available by default** in the offscreen document and its Worker, with `shader-f16`.
- Playwright headless Chromium: `navigator.gpu` exists but `requestAdapter()` returns null → e2e covers the CPU path.
- Offscreen docs only expose `chrome.runtime`: there is no `chrome.storage` there.
- **OPEN**: ORT inference timings in the Chromium offscreen doc (WASM multi-thread, WebGPU in Helium). Spike files are ready in `/tmp/cwb-spike/ort-cr` (they won't survive a reboot; see HANDOFF for how to recreate them).

### Planned architecture (to be confirmed by the remaining spikes)

- **Engine in a dedicated Worker** (`engine.worker.ts`): decode (`createImageBitmap`), preprocess, ORT, postprocess, blur-fusion matting, PNG encode (`OffscreenCanvas.convertToBlob`). Shared by both browsers. Workers have WebGPU in both (verified).
- Worker owner ("engine host"): the **offscreen document** on Chromium, the **background event page** on Firefox. The owner runs the 5-min idle timer and calls `worker.terminate()`, which frees WASM heap and GPU buffers.
- Queue and job orchestration live in the background (they need the menus/scripting/downloads/tabs APIs). Chromium SW lifetime is extended by progress messages from the offscreen doc. **OPEN**: Firefox event-page keepalive during a long CPU job (test with a short `extensions.background.idle.timeout`).
- Clicked image on Chromium: on-demand injected script matching `info.srcUrl` against `currentSrc`/`src` in `info.frameId`, instead of an always-on content script (less intrusive). Firefox: `menus.getTargetElement(targetElementId)`.
- Hotlink-protected cross-origin images on Chromium: the SW fetch has no page `Referer`, and a content-script fetch is CORS-bound. **OPEN**: a cross-origin Referer check may need `declarativeNetRequestWithHostAccess` (session rule that sets `Referer` for the extension's own requests). That permission isn't on the owner's list, so if it's adopted, flag it as a deviation.

### Still OPEN from Part 3
- AMO per-file size limit (200 MB?).
- `wxt zip -b firefox` sources zip.
- Firefox host permissions on a real (non-temporary) install.
- Firefox event page keepalive / idle unload interplay.
- What ORT does automatically when `shader-f16` is missing.
- Current WebGPU enable steps for Chromium 158 on Linux (Helium had it on by default here).
- Clipboard behavior (Firefox `setImageData` transparency in GIMP/Krita/LibreOffice; Chromium content-script `ClipboardItem`).
