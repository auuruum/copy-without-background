# Decisions and verified assumptions

Each entry: decision or finding, reason/evidence, rejected alternatives.
Status tags for Part 3 `[verify]` items: **CONFIRMED**, **CORRECTED**, **OPEN**.

## M0: Verification log (started 2026-12-10)

### Tool versions (npm registry, 2026-12-10)

| Package                     | Version | License      | Notes                                                                                                           |
| --------------------------- | ------- | ------------ | --------------------------------------------------------------------------------------------------------------- |
| wxt                         | 0.21.5  | MIT          |                                                                                                                 |
| onnxruntime-web / -node     | 1.31.1  | MIT          |                                                                                                                 |
| @playwright/test            | 1.65.2  | Apache-2.0   | bundled Chromium is 159 (`HeadlessChrome/159`)                                                                  |
| web-ext                     | 10.9.0  | **MPL-2.0**  | dev-only tool, never shipped. License check must be strict for prod deps and allow MPL-2.0 for listed dev tools |
| typescript                  | 7.0.2   | Apache-2.0   |                                                                                                                 |
| vitest                      | 5.1.2   | MIT          |                                                                                                                 |
| oxlint                      | 1.97.0  | MIT          |                                                                                                                 |
| prettier                    | 3.10.2  | MIT          |                                                                                                                 |
| license-checker-rseidelsohn | 5.0.1   | BSD-3-Clause |                                                                                                                 |

Rejected: `sharp` for icon export (its prebuilt libvips binary is LGPL-3.0). Plan: render the SVG with Playwright Chromium (already a dev dep) and screenshot each size.

### onnxruntime-web build to ship — CONFIRMED / CORRECTED

Evidence: inspected `onnxruntime-web@1.31.1` `dist/` and `lib/wasm/wasm-utils-import.ts`.

- Default export (`onnxruntime-web`, `ort.bundle.min.mjs`) is the **JSEP** build: one binary `ort-wasm-simd-threaded.jsep.wasm` (29.5 MB) serves both the `webgpu` and `wasm` EPs.
- `onnxruntime-web/webgpu` is the newer native WebGPU EP (`ort-wasm-simd-threaded.asyncify.wasm`, 28.7 MB).
- `onnxruntime-web/jspi` uses `…jspi.wasm` (17.9 MB) and needs JSPI in the browser.
- Plain WASM only: `ort-wasm-simd-threaded.wasm` (14.8 MB).
- Size budget estimate (~27 MB for ORT) holds: ship exactly one of these binaries.
- **Decision: ship the default JSEP build** (`onnxruntime-web`, one 29.5 MB binary). After the MaxPool fix, ISNet runs correctly on its `webgpu` and `wasm` EPs in both browsers (see the inference spike below). The native `onnxruntime-web/webgpu` build was only marginally faster on cold runs and did not fix BiRefNet. Rejected: shipping two binaries.

### ISNet weights and fp16 conversion — CORRECTED

- rembg `v0.0.0` `isnet-general-use.onnx`: 178,648,008 bytes, sha256 `60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a`, md5 `fc16ebd8b0c10d971d3513d564d01e29` (matches rembg 2.0.91's pinned md5).
- Graph: opset 13, input `input_image` f32 `[1,3,1024,1024]`, 12 outputs, first is `output_image` f32 `[1,1,1024,1024]`. The graph **already ends in Sigmoid**. Fetch only `output_image` at run time.
- **`onnxconverter-common` 1.16.0 `keep_io_types=True` produces an invalid graph**: ORT rejects it with `Type parameter (T) of Optype (Conv) bound to different types … (/side1/Conv)`. `Resize` is on its default block list and the cast insertion around it is wrong. Removing `Resize` from the block list fails too.
- **Fix used:** `onnxruntime.transformers.float16.convert_float_to_float16(keep_io_types=True)` (onnxruntime 1.23.2) plus a topological sort, because the converter appends its input-cast node at the end and `onnx.checker` rejects that. The result has 238 fp16 initializers and 13 Casts.
- **MaxPool `ceil_mode`:** all 33 ISNet MaxPools are k=2, s=2, no pads, `ceil_mode=1`. onnxruntime-web's WebGPU kernel can't execute `ceil_mode=1`. With the fixed 1024×1024 input every pool input is even-sized (smallest 32×32), so `ceil_mode=0` is bit-identical. The script sets it to 0 and **exits if any pool window wouldn't tile exactly** (shape inference check). That was simpler than option (a), `Pad(-inf)`, and equally exact.
- Output (2026-12-10, with the MaxPool fix): 90,648,790 bytes, sha256 `0c08662896b4564b4b51df2ce58628abed765993cbb452fc5dae073d4e8731c1`, deterministic across runs. Superseded the pre-fix `d8b20766…177807`. On ORT CPU (Python), max |fp16 − fp32| on `output_image` is 7.5e-5 for a random input.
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
    **RESOLVED** by clearing `ceil_mode` (see the ISNet section).
  - **WebGPU (JSEP) BiRefNet-lite fp16 FAILS** in Firefox: `kernel "[Cast] graph_input_cast0" is not allowed to be called recursively`. Not yet tested on Chromium; it may be specific to Firefox's WebGPU. OPEN.

### Chromium capabilities — spike, MV3 service worker + offscreen document + Worker

- Playwright bundled Chromium 159 (headless, `channel: 'chromium'`) and Helium 0.22.7.1 (Chromium 158), extension loaded with `--load-extension`.
- **Offscreen document is `crossOriginIsolated` with SAB** when the manifest has `cross_origin_embedder_policy: require-corp` + `cross_origin_opener_policy: same-origin`. A Worker inside it is too. → multi-threaded WASM is possible on Chromium. CONFIRMED.
- **Helium (Linux, NVIDIA): WebGPU adapter available by default** in the offscreen document and its Worker, with `shader-f16`.
- Playwright headless Chromium: `navigator.gpu` exists but `requestAdapter()` returns null → e2e covers the CPU path.
- Offscreen docs only expose `chrome.runtime`: there is no `chrome.storage` there.

### Inference spike (2026-12-10): ORT 1.31.1 in a dedicated module Worker

Model fp16 at 1024×1024, synthetic input. Host: Firefox background page, Chromium offscreen doc. Measured on an RTX 4060 machine; times are for one run (cold / warm).

| Browser               | Build / EP             | Model | Threads | Create | Run (cold / warm) |
| --------------------- | ---------------------- | ----- | ------- | ------ | ----------------- |
| Firefox 161           | JSEP / webgpu          | ISNet | 1       | 331 ms | 312 / 186 ms      |
| Firefox 161           | native webgpu / webgpu | ISNet | 1       | 335 ms | 252 / 184 ms      |
| Firefox 161           | JSEP / wasm            | ISNet | 1       | 236 ms | 7.8 / 7.7 s       |
| Chromium 159 headless | JSEP / wasm            | ISNet | 4       | 523 ms | 2.1 / 2.1 s       |
| Helium (Cr 158)       | JSEP / webgpu          | ISNet | 4       | 643 ms | 548 / 92 ms       |
| Helium (Cr 158)       | native webgpu / webgpu | ISNet | 4       | 723 ms | 276 / 79 ms       |

- ISNet output stats agree across all EPs and browsers (mean 0.00345–0.00349, max 0.068, no NaN). CONFIRMED: ISNet fp16 is correct on WebGPU and WASM.
- **BiRefNet-lite fp16 (`onnx-community`) does not run in either browser**:
  - Firefox JSEP webgpu: `[Cast] … called recursively`.
  - Firefox native webgpu: `Failed to create a WebGPU compute pipeline`.
  - Helium JSEP webgpu: `std::bad_alloc`.
  - Helium native webgpu: `numbers_storage_buffers_ <= limits_.maxStorageBuffersPerShaderStage`.
  - Chromium JSEP wasm (4 threads): `std::bad_alloc`, also with mem arena and mem pattern off and with `graphOptimizationLevel: 'basic'`.

  The wasm32 heap (4 GB) appears too small for BiRefNet at 1024².

- **DECISION (owner, 2026-12-10): BiRefNet-lite is out of v1** (spec deviation, flag it in the handoff). v1 ships ISNet only. The model registry stays pluggable (descriptor with `source: 'bundled' | 'download'`), but no downloadable model ships, so the popup's Download/Delete UI and the M7 download e2e are deferred to TODO. Rejected: shipping a model that can't run, and spending more spike time (fp32 graph, lower resolution, wasm64) before the v1 concept is proven.
- Spike files: `/tmp/cwb-spike` (`ff/`, `cr/`, `cr-run.mjs`, `cfg-*.json`, `report-*.log`).

### Planned architecture (to be confirmed by the remaining spikes)

- **Engine in a dedicated Worker** (`engine.worker.ts`): decode (`createImageBitmap`), preprocess, ORT, postprocess, blur-fusion matting, PNG encode (`OffscreenCanvas.convertToBlob`). Shared by both browsers. Workers have WebGPU in both (verified).
- Worker owner ("engine host"): the **offscreen document** on Chromium, the **background event page** on Firefox. The owner runs the 5-min idle timer and calls `worker.terminate()`, which frees WASM heap and GPU buffers.
- Queue and job orchestration live in the background (they need the menus/scripting/downloads/tabs APIs). Chromium SW lifetime is extended by progress messages from the offscreen doc. **OPEN**: Firefox event-page keepalive during a long CPU job (test with a short `extensions.background.idle.timeout`).
- Clicked image on Chromium: on-demand injected script matching `info.srcUrl` against `currentSrc`/`src` in `info.frameId`, instead of an always-on content script (less intrusive). Firefox: `menus.getTargetElement(targetElementId)`.
- Hotlink-protected cross-origin images on Chromium: the SW fetch has no page `Referer`, and a content-script fetch is CORS-bound. **OPEN**: a cross-origin Referer check may need `declarativeNetRequestWithHostAccess` (session rule that sets `Referer` for the extension's own requests). That permission isn't on the owner's list, so if it's adopted, flag it as a deviation.

### Still OPEN from Part 3

Each is verified in the milestone that first depends on it: clipboard → M6, keepalive → M3, Referer → M4, AMO size and sources zip → M9, Firefox host permissions and WebGPU enable steps → M7.

- AMO per-file size limit (200 MB?).
- `wxt zip -b firefox` sources zip.
- Firefox host permissions on a real (non-temporary) install.
- Firefox event page keepalive / idle unload interplay.
- What ORT does automatically when `shader-f16` is missing.
- Current WebGPU enable steps for Chromium 158 on Linux (Helium had it on by default here).
- Clipboard behavior (Firefox `setImageData` transparency in GIMP/Krita/LibreOffice; Chromium content-script `ClipboardItem`).

## M1: Scaffold

- **`manifestVersion: 3` is set in `wxt.config.ts`.** WXT 0.21 builds Firefox as MV2 by default.
- **The permission is `menus` on Firefox and `contextMenus` on Chromium.** `menus.getTargetElement` (M4) is only available with `menus`. The background code uses `browser.menus ?? browser.contextMenus`.
- **`gecko_android.strict_min_version: "142.0"`** is in the manifest because `data_collection_permissions` needs Firefox for Android 142+, and without it `web-ext lint` warns. The key only sets a minimum version; whether Android is offered is decided on AMO.
- **Permissions are added per milestone, as each one is first used.** The M1 manifest has only the menu permission.
- **Icons** are rendered from `assets/icon.svg` by Playwright Chromium (`pnpm icons`) and committed under `public/icon/`.
- **Menu e2e:** no API lists context-menu items, so the test calls `contextMenus.update(id, {})` on each id; it rejects for unknown ids. The same probe passed in a headless Firefox `web-ext run` (all 3 ids, localized title). Opening the native menu UI itself stays in the manual checklist.

## M2: Model pipeline

- **Model descriptor** (`src/lib/models`): id, name, size, license, sha256, source (`bundled` path or `download` URL), input size and names, mean/std, and the output activation (`none` | `sigmoid`). Min-max normalization is always applied. BiRefNet would only need `sigmoid` and ImageNet mean/std.
- **The resize is pure TypeScript** (`src/lib/image/resample.ts`): separable, antialiased triangle filter (Pillow BILINEAR semantics). It's the same code in the browser and in the Node golden test, so the test checks exactly what ships. Rejected: canvas `drawImage` scaling, which is untestable in Node and differs per browser.
- **Golden test results**: IoU vs rembg (fp32 ISNet, LANCZOS) is **0.9993–0.9996** on all 5 fixtures. fp16 vs fp32 through our pipeline: **IoU 1.0, max |Δ| ≤ 0.0005**. The threshold is 0.98.
- **Fixtures are synthetic** (`scripts/models/golden-reference.py`, seeded PIL drawings: sphere, mug, star, figure, table scene; 333×500 up to 1600×900), so no image licensing is involved. Only one fixture has noise: noise doesn't compress, and the fixtures total ~420 KB.
- **`fetch-models`** caches in `.cache/models` and copies to `public/models/` (both gitignored). It runs from `postinstall`, `dev`, `build` and `zip`; `--golden` also fetches the fp32 model from rembg's release. **Until STOP 1 the `models-v1` URL returns 404**, so it relies on the locally converted cache.
- **pnpm `allowBuilds`**: `onnxruntime-node` and `protobufjs` install scripts are denied. ORT-node's script only downloads optional GPU binaries, and the CPU binary ships in the package.

## M3: Inference engine

- **Shape.** `InferenceEngine` (`src/lib/engine`) owns one dedicated module Worker (`inference-worker.js`). The worker loads ORT, picks the backend, and does pre- and post-processing, so the host thread only decodes. The host is `createLocalHost()` (`src/lib/host`): the **offscreen document** on Chromium (reason `WORKERS`, created on demand) and the **background event page** on Firefox. The background talks to it through one `HostRequest` union: runtime messaging on Chromium, a direct call on Firefox.
- **ORT is loaded as a separate package file** (`ort/ort.bundle.min.mjs` + `ort-wasm-simd-threaded.jsep.wasm`, copied by a `build:publicAssets` hook) via `import()` from the worker, as in the spike. Bundling ORT into the worker chunk was rejected: ORT's threaded WASM starts pthread workers from its own module URL, which would then be our worker script.
- **Backend choice** (in the worker): Force CPU → wasm; no `navigator.gpu` / no adapter / **no `shader-f16`** → wasm (with a recorded `fallbackReason`); else webgpu, reusing the probed adapter. If WebGPU session creation fails, or a run throws or returns NaN, the worker falls back to WASM once and stays there.
- **Threads:** `crossOriginIsolated ? min(4, cores) : 1`. The Chromium manifest sets COEP `require-corp` + COOP `same-origin` (Chromium only), giving the offscreen doc 4 threads. Firefox has no cross-origin isolation for extension pages, so it uses 1 thread.
- **Idle unload:** after each run the engine arms a 5-minute timer. When it fires, it **terminates the worker**, which frees the ORT heap and GPU buffers in one step. On Chromium the offscreen doc then messages the service worker, which **closes the document**. On Firefox the event page may then suspend.
- **Firefox keepalive (verified):** while the engine isn't `unloaded`, the background calls `runtime.getPlatformInfo()` every 20 s. In headless Firefox 161 with a 60 s idle window, the page stayed alive the full 60 s. It suspended ~25–30 s after the unload (heartbeats stopped). Without the keepalive it would have suspended at ~30 s.
- **Measured (640×480 fixture):**

| Host                                      | Backend              | Load   | Inference (cold / warm) |
| ----------------------------------------- | -------------------- | ------ | ----------------------- |
| Chromium headless (Playwright), offscreen | wasm ×4 (no adapter) | 0.70 s | 2.12 / 2.07 s           |
| Firefox 161 headless, background page     | webgpu               | 0.46 s | 0.26 / 0.22 s           |
| Firefox 161 headless, Force CPU           | wasm ×1              | 0.37 s | 12.5 s                  |

Pre-processing takes ~45 ms and post-processing ~15 ms at this size.

- **`web-ext lint`: 0 errors, 3 expected warnings.** Two are `UNSAFE_VAR_ASSIGNMENT` for the computed `import()`: ours loads the packaged ORT, and ORT's own. The third is `DANGEROUS_EVAL` for a `new Function` inside ORT's emscripten glue: the CSP has no `unsafe-eval`, so that path can't run. Explain all three in the AMO reviewer notes (M9).
- **Debug path:** the background exposes `globalThis.cwbDebug.{run,status,unload,setIdle}`, which is used by `e2e/engine.spec.ts` and handy from the background console. The e2e test runs full ISNet in the offscreen doc on the WASM fallback and checks IoU ≥ 0.98 vs the rembg reference, multi-threading, warm reuse, and that the offscreen doc closes after a 1 s idle.

## M4: Image acquisition

- **Finding the clicked element.** Firefox uses `menus.getTargetElement(targetElementId)` inside a function injected with `scripting.executeScript` into `info.frameId`. Chromium (and the Firefox fallback) uses the same injected function to match `info.srcUrl` against `currentSrc`, then `src`, of `document.images` in that frame. **There's no always-on content script.** Tracking `contextmenu` in every page was rejected: it costs every page load something for a rare action. The matching approach's only weakness is several `<img>` with the same URL but different `srcset`, which is rare and harmless.
- **Largest source** (`pickLargestSource`, unit-tested): the candidates are the `<img srcset>` plus the `srcset` of `<picture><source>` elements whose `media` matches. Pick the widest `w` candidate if it's wider than `naturalWidth`. Without `w` candidates, pick the densest `x > 1`. Otherwise use `currentSrc`/`src`. The `srcset` parser follows the HTML algorithm, handling commas in URLs, `data:` candidates, and `h`/invalid descriptors.
- **Fallback chain** (`withImage`):
  1. The host's own fetch, with `credentials: 'include'`. Host permissions bypass CORS.
  2. A `fetch` inside the page frame, which sends the page's Referer and cookies and is the only way to read `blob:`. The bytes come back as a data URL, because Chromium messaging is JSON-only.
  3. Drawing the loaded `<img>` to a canvas, unless the canvas is tainted.

  `svg`, `too-large` and `engine` errors stop the chain. All other errors try the next route, and if every route fails, the first error is reported.

- **Verified in both browsers:** the e2e test on Chromium, plus a headless Firefox 161 probe with the same fixture server, covering same-origin, cross-origin (no CORS headers), `srcset` → the 256w candidate, `data:`, `blob:` → via page, Referer-protected → via page, an image in a cross-origin iframe, and an SVG → `svg` error. **COEP `require-corp` on the offscreen doc doesn't block** extension fetches of cross-origin images without CORP/CORS headers.
- **Known limitation (Chromium):** a cross-origin, Referer-protected image without CORS headers fails. The extension fetch sends no Referer, the page fetch is blocked by CORS, and the canvas is tainted. Fixing it needs `declarativeNetRequest` to set the Referer, which isn't in the accepted permission list, so it goes to TODO. Firefox content-script fetches bypass CORS through host permissions, so this case should work there (not covered by the fixture).
- **Limits:** max side 16384 px and max area 50 MP (~8 bytes/pixel for RGBA plus the float mask, so ~400 MB at the limit). Larger images fail with `too-large`; they're never downscaled. SVG is detected by MIME type or by sniffing `<svg` in the first 512 bytes when the type isn't a raster `image/*`.
- **Permissions added:** `activeTab`, `scripting`, `host_permissions: ['<all_urls>']`. On a temporary Firefox install, `permissions.contains({origins: ['<all_urls>']})` is `true`. Whether a signed install grants it is still to be checked in M7.
- **Not covered by automation:** Firefox's `targetElementId` path needs a real right-click. Covered by the manual checklist.

## M5: Post-processing

- **Everything after inference runs in the worker:**
  1. upscale the mask (`toMask`, M2);
  2. blur-fusion decontamination (`src/lib/matting`);
  3. PNG encode with `OffscreenCanvas.convertToBlob`.

  The worker reports a `cleaning-edges` stage before step 2, and the host gets a PNG `Blob` back. `output: 'mask'` skips steps 2–3, for the debug path.

- **Blur fusion is a straight port of the paper's two-pass reference** (`FB_blur_fusion_foreground_estimator_2`, windows 90 then 6, ε = 1e-5). It uses box blurs with an odd window of `2·⌊r/2⌋+1` and in-bounds averaging at the borders (cv2 reflects there instead). **Checked against the reference Python/cv2 code** on the synthetic scene: band error 0.2136 → 0.0247 with a 20 px transition, which the test requires to be < 0.04. With a 60 px transition the reference gets 0.0940 and the port matches it; there's a test for that. Opaque pixels keep their color exactly.
- **Memory:** one channel at a time with 5 float buffers (~20 B/px). 6000×4000 in Node: 2.1 s, 750 MB RSS including the inputs.
- **PNG encode:** the straight-alpha RGBA goes through `putImageData`. Canvas stores premultiplied pixels internally, so very low alphas lose some color precision. That's invisible in practice, and much faster than a JS PNG encoder.
- **6000×4000 (done-when), measured:**

| Browser              | Backend | Decode | Pre    | Inference | Mask upscale | Matting | Encode |
| -------------------- | ------- | ------ | ------ | --------- | ------------ | ------- | ------ |
| Chromium headless    | wasm ×4 | 0.93 s | 0.29 s | 2.07 s    | 0.14 s       | 2.16 s  | 0.04 s |
| Firefox 161 headless | webgpu  | 0.93 s | 0.59 s | 0.27 s    | 0.26 s       | 2.27 s  | 0.08 s |

Matting dominates on GPU, so it's the WebGPU candidate (TODO).

- Visual check on the golden fixtures, composited over a checkerboard: clean edges, no background halo.

## M6: Outputs

- **Results live in the host,** keyed by a job id, until they're released (download finished, copy done) or 10 minutes pass. That window is also what the Chromium [Click to copy] fallback (M7) reads from. The offscreen document closes only when the model is unloaded **and** no results are pending, so a blob URL can't vanish under a running download.
- **Download:** the host creates the blob URL; the background calls `downloads.download({ filename, saveAs, conflictAction: 'uniquify' })`, waits for `complete`/`interrupted`, then releases (revokes) it. A cancelled Save As dialog (Firefox throws) counts as `interrupted`. Known edge: a Save As dialog left open past the 10-minute TTL loses its blob.
- **Copy, Firefox:** the host (background page) calls `clipboard.setImageData(png, 'png')`. This works without page focus. Verified with `wl-paste` (see TESTING.md).
- **Copy, Chromium:** a function injected into the clicked frame opens `runtime.connect({ name: 'cwb-png:<job>' })` straight to the offscreen document. It receives the PNG as 8 MB base64 chunks, because runtime messages are JSON and capped at 64 MB, and a photo-sized PNG can exceed that once base64-encoded. It then writes `new ClipboardItem({ 'image/png': promise })`. On failure, the result stays in the host for the M7 fallback.
- **Engine errors are final** in the fetch fallback chain: the host wraps non-pipeline engine errors as `PipelineError('engine')`.
- **Permissions added:** `downloads`, `clipboardWrite`.
- **Service worker lifetime (Chromium):** stage messages from the offscreen doc, and the extension API calls of each job, keep resetting the 30 s idle timer. A single run is at most ~15 s on CPU.

## M7: UI

- **Queue in the background** (`lib/jobs/queue.ts`). One job runs at a time, in click order, across all tabs. Each tab only sees its own rows. A job runs fetching → loading model (cold only) → removing background → cleaning edges → copying or saving. It ends as copied, saved, copy-failed or error. Host stages arrive as `cwb-host-stage` messages on Chromium and as a direct hook on Firefox.
- **Cancel (✕):**
  - A queued job is removed and never runs.
  - A running job's row disappears at once, and the background sends `cancel` to the host. The host throws `PipelineError('cancelled')` after the image loads and again after inference. If the result already exists, the host releases it, and the background also checks before output. Inference can't be interrupted mid-run, so a cancelled run still finishes in the worker, and its result is thrown away.
  - `cancelled` is final in the fetch fallback chain.
- **Toast:** an unlisted script, `/toast.js`, is injected on demand with `scripting.executeScript({ files })` into the tab's top frame. It is injected only when a job starts in that tab.
  - It renders in an open shadow root on a `<cwb-toast>` element. The host element's position and z-index are inline `!important` styles.
  - The background pushes the tab's full job list, so updates are idempotent, and the toast acks each update. A missing ack means the toast is gone after a navigation, so the background re-injects it.
  - If injection fails, the tab switches to **badge** mode (`…` / `✓` / `!`, scoped to the tab). The error text goes into the action title.
  - Success rows auto-hide after 4 s; errors stay until closed. Colors follow `prefers-color-scheme`. Under `prefers-reduced-motion` the spinner and the slide-in animation are off.
  - Open vs closed shadow root: open makes the e2e tests simple, and isolation is the same. Rejected: the `popover` top layer, which adds complexity for rare full-screen pages.
- **CPU line:** a moving average of measured WASM processing time per image (`local:cpuJobMs`; model load excluded), with a default of 15 s before the first measurement.
  - It is shown on every unfinished row once the host reports `wasm` (the `removing-background` stage carries the backend).
  - It is predicted at enqueue time when Force CPU is on or the last job ran on WASM.
- **Copy fallback (Chromium):**
  - A `copy-failed` row offers **Click to copy**: the toast streams the PNG over the same `cwb-png:` port and writes the clipboard inside the click handler, so it has a user gesture. It also offers **Download instead**: the host's new `blob-url` request, then a normal download.
  - On restricted pages there is no toast, so the **popup** lists the tab's jobs with the same buttons. The popup is a focused extension page and can write the clipboard itself.
- **Popup** (plain TS):
  - **Model:** a radio list. ISNet only, since BiRefNet-lite and its download flow are deferred. `local:selectedModel` is wired through to the host.
  - **Acceleration status:** the last job's backend (`session:lastBackend`). Before any job, it probes `requestAdapter()` + `shader-f16` from the popup, the same test the worker uses. Toggling Force CPU clears the stale last backend.
  - **Settings:** Auto / Force CPU, and Ask where to save.
  - **Footer:** version and repo link.
  - **Firefox:** a banner with `permissions.request` if `<all_urls>` isn't granted.
- **WebGPU enable steps:**
  - Firefox (`about:config` → `dom.webgpu.enabled`): CONFIRMED in M0.
  - Chromium (`#enable-unsafe-webgpu`, `#enable-vulkan`, check `chrome://gpu`): **OPEN**. This is the commonly documented Linux recipe, but it hasn't been tried here, because Helium had WebGPU on by default.
- **Firefox signed-install host permissions: still OPEN.** This needs a signed build (M9, after STOP 2). The popup banner covers the case where access is missing.
- **e2e focus:** Playwright makes every page report focus. The copy-fallback test turns this off with CDP `Emulation.setFocusEmulationEnabled(false)` and then switches tabs, which really blurs the page.
- **Not covered by e2e:** the Firefox toast and badge. Playwright can't load Firefox extensions, so they're on the manual checklist.

## M8: Hardening

- **Every failure has a code.** `PipelineError` gained `clipboard` (Firefox `setImageData` failed), `expired` (the stored result is gone) and `interrupted` (the offscreen document closed or didn't answer mid-request). `errorMessageKey` maps codes only and no longer matches message text. Anything without a code shows the generic "Something went wrong". A unit test checks that every code has an English message.
- **Final vs retryable errors.** Only `blocked`, `not-found`, `http`, `network` and `decode` move on to the next fetch route, because another route can fix them (cookies, Referer, a canvas copy). Everything else stops the chain, so a clipboard failure no longer reruns the whole job twice. This logic lives in one place: `isFinalError`.
- **Cancel always wins.** If a cancelled job also fails (for example its fetch errors), the host reports `cancelled`, not the error. Cancel marks for jobs that never reach a stage boundary expire with the result TTL (10 min). Before this, they stayed in memory for good.
- **Releasing a result is best effort.** A failed `release` after a successful copy or download doesn't fail the job.
- **Navigation:** jobs keep running across navigation. On `loading`, the tab's failed rows are dropped, because they belonged to the old page. `copy-failed` rows stay, since their result is still usable. On `complete`, the tab's rows are sent again, which injects the toast into the new document. Rejected: cancelling jobs on navigation. Downloads are still wanted after you leave the page.
- **Tab close:** the tab's jobs are dropped and a running job is cancelled in the host, so nothing is saved and nothing is stored (covered by e2e).
- **Background lifetime:** `createKeepAlive` calls `runtime.getPlatformInfo()` every 20 s while any job is queued or running, on both browsers. On Firefox it also does this while the model is loaded, because the event page is the host. Before this, Chromium relied only on stage messages, and those don't come during a long CPU inference.
- **Extension reload or update mid-job:** while the toast shows unfinished jobs, it holds a `cwb-toast` port to the background. When the port disconnects, the unfinished rows turn into "interrupted" errors. An orphaned toast (no extension context) still closes rows locally, and its i18n strings are cached up front, because `i18n` stops working once the context is gone. A re-injected toast removes any `<cwb-toast>` left behind by an orphaned copy.
  - Ports reach every extension context that listens. The offscreen document ignores `cwb-toast` ports without disconnecting, because disconnecting one receiver closes the port for the sender. The service worker answers `cwb-png:` ports with "expired" when no offscreen document exists, so Click to copy doesn't hang.
  - e2e covers the interrupted row and closing it. It can't cover the reloaded copy taking over: Chromium blocks an extension loaded with `--load-extension` after `runtime.reload()`. That's on the manual checklist.
- **Toast accessibility:** the list is `role="status"` + `aria-live="polite"`, and the buttons are native `<button>`s with labels. The toast never takes focus. If the focused button goes away (its row closed or auto-hid, or the copy buttons were hidden), focus moves to the ✕ of the row now in that place. This means keyboard users don't land back at the top of the page. **Escape** on a row closes it.
- **Leaks:**
  - The worker disposes its output tensor on the NaN path too.
  - Bitmaps are closed in `finally`.
  - Object URLs are revoked on release or TTL.
  - The queue, the feedback queues and the cancel marks are all bounded.
- **Soak test:** 20 × 1600×900 downloads in a row in headless Chromium (WASM). It sums `VmRSS` of every process started with the test profile, read from `/proc` (Linux only). Measured: 2.32–2.53 GiB, flat after the first job. The test requires jobs 16–20 to stay within 100 MiB of the warm level (jobs 4–6). Measured: they peak at 2407 MiB, below the warm peak of 2433 MiB.
  - Rejected: `performance.measureUserAgentSpecificMemory()` in the offscreen document. It waits for a GC, about 60 s per call even with `ForceEagerMeasureMemory`.
  - Rejected: `performance.memory`, which misses the worker's WASM heap.

## M9: Docs, CI, signing

Owner decisions (2026-12-12):

- **Distribution is GitHub Releases only for v0.1.0.** Firefox gets a Mozilla-signed **unlisted** `.xpi`, Chromium browsers a zip for Load unpacked. Publishing to AMO (listed) and the Chrome Web Store moved to `TODO.md`. One version can't be both listed and unlisted on AMO, so the two can't ship the same version number anyway.
- **Firefox self-updates:** `browser_specific_settings.gecko.update_url` = `…/releases/latest/download/updates.json`. The release workflow writes `updates.json` with the `.xpi` link and its SHA-256. AMO rejects `update_url` on listed versions, so remove it when listing there.
- **Signing uploads the sources zip** (`--upload-source-code`), plus reviewer notes from `docs/AMO_REVIEWER_NOTES.md` (build steps, the three expected `web-ext lint` warnings, the model download). The sources zip leaves out `public/models/**` (the 87 MB model is fetched by `pnpm install`), the screenshots and test output. 82 MB → 0.6 MB.
- **License policy** (`pnpm check:licenses`, in CI): production dependencies must be MIT, Apache-2.0, BSD-2/3-Clause, ISC or 0BSD. Dev-only tooling, which is never shipped, may also use MPL-2.0 (`web-ext`, `addons-linter`, `lightningcss`), CC0-1.0, CC-BY-4.0, BlueOak-1.0.0, Python-2.0, Zlib, Unlicense. `A OR B` passes if either side does. It reads `pnpm licenses list --json`, so no extra dependency. Rejected: `license-checker-rseidelsohn` (an extra dependency for the same data).

Verified:

- **AMO size limit: 200 MB per file. CONFIRMED** ([Extension Workshop](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/): "The maximum file size accepted is 200 MB"). Our zips are 89 MB, and 115 MB unpacked. `pnpm check:size` fails CI if an unpacked build exceeds 200 MB, an upper bound for the zip.
- **`wxt zip -b firefox` sources zip. CONFIRMED:** it writes `<name>-<version>-sources.zip` next to the Firefox zip and skips dotfiles (`.env`) by default.
- **Firefox host permissions on a signed install. CONFIRMED.** AMO signed `0.0.1` unlisted on 2026-12-12 (approval took ~25 min, the first submission). In Firefox 161, installed through `AddonManager.getInstallForURL(file:…xpi).install()`, the same path as clicking the link: `installType: "normal"`, `signedState: 2` (signed), and `permissions.contains({origins: ['<all_urls>']})` is **true**, with no extra prompt. A sideload from `profile/extensions/` gives the same result. The popup's permission banner remains as a fallback for users who revoke access.
- **WebGPU enable steps. CONFIRMED against the docs, not on other hardware.** MDN compat data: Firefox has WebGPU on by default on Windows (141+) and Apple-silicon macOS (145/147+), and not on Linux or Intel Macs. Chrome has it on by default on Windows, macOS and ChromeOS since 113, and on Linux since 144 for Intel Gen12+ GPUs only. Chrome's [troubleshooting page](https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips) gives the same flags as the popup: `#enable-unsafe-webgpu`, and `#enable-vulkan` on Linux (`#ignore-gpu-blocklist` for blocklisted GPUs). Firefox's `about:config` → `dom.webgpu.enabled` works here (M0). Whether `gfx.webgpu.ignore-blocklist` is also needed on other GPUs stays unchecked: only one GPU is available.

Tooling:

- **Release workflow** (`.github/workflows/release.yml`, on tag `v*`): checks the tag against `package.json`, runs `pnpm zip` and `pnpm zip:firefox`, then the size check. It signs on AMO when the `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` repository secrets exist and skips signing otherwise. `scripts/release-assets.ts` writes the release notes: install steps for both browsers, WebGPU tips, the CHANGELOG section, and a file table. The notes fall back to a temporary-install section when there's no `.xpi`. Then `gh release create` attaches every zip, plus the `.xpi` and `updates.json` if there are any.
- **`pnpm sign:firefox`** (`scripts/sign-firefox.ts`): `web-ext sign --channel=unlisted`. The credentials come from `.env` (`node --env-file-if-exists`) and go to web-ext through `WEB_EXT_API_KEY`/`WEB_EXT_API_SECRET`, not the command line. The output is `artifacts/copy-without-background-<version>.xpi`.
- **Signing survives dropped connections (v0.1.1).** `web-ext sign` rejects on the first failed status check while waiting for approval, and AMO accepts a version only once. The v0.1.1 release run died on one `fetch failed` after the upload. Now, if web-ext fails after the version reached AMO, or the version is already there on a rerun, `sign-firefox.ts` polls the AMO API itself (every 30 s, up to an hour). It retries network and 5xx errors and fails at once on other HTTP errors. It downloads the signed file, checks it against AMO's sha256, and checks that it holds this build (every file byte for byte, `manifest.json` as JSON because AMO reformats it). An upload from other code under the same version fails the run.
- **Benchmarks** for the README: Chromium through Playwright (`launchPersistentContext`, with Helium headed for WebGPU). Firefox 161 through **WebDriver BiDi** (`--remote-debugging-port`, `webExtension.install`). BiDi refuses to navigate to `moz-extension://` directly, so a chrome-scope `gBrowser.addTab` opens the popup page (this needs `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` + `--remote-allow-system-access`). The popup page then calls `runtime.getBackgroundPage().cwbDebug.run`. A fixed UUID comes from the `extensions.webextensions.uuids` pref. This also makes Firefox e2e possible later.
- **Found while benchmarking:** Chromium CPU inference gets ~3× slower after the model is unloaded and reloaded (see `TODO.md`). The README marks the affected row.

## AMO listed (2026-12-13)

Owner decision: Firefox moves from the self-distributed unlisted `.xpi` to a **listed** version on AMO (same add-on ID, `https://addons.mozilla.org/firefox/addon/copy-without-background/`). This supersedes the M9 "GitHub Releases only" and "Firefox self-updates" decisions.

- `gecko.update_url` is gone (AMO rejects it on listed versions). `sign-firefox.ts` refuses to submit a build that still has it.
- `scripts/sign-firefox.ts` submits with `--channel=listed --approval-timeout=0`: AMO distributes and updates listed versions itself, so the release doesn't wait for review and attaches no `.xpi` or `updates.json`.
- `sign-firefox.ts` no longer polls AMO, downloads the signed file or compares it with the build: the M9 tooling entries on signing describe the unlisted flow. When the version is already on AMO (a rerun, or web-ext failing after the upload), it checks that the version is listed, not disabled and has the sources zip attached, and fails otherwise. It can't tell whether that version came from this build (AMO keeps no hash of the unsigned upload), so only the tag workflow submits: the script exits unless `GITHUB_ACTIONS` is set and `GITHUB_REF` is `refs/tags/v<version>`, and the local `pnpm sign:firefox` script is gone.
- No `gecko_android`: AMO treats it as Android compatibility, and Firefox for Android has no `menus` API.
- The listing (slug, categories, summary, description, homepage, support URL, license, Firefox-only compatibility) lives in `store/amo-listing.json` and goes up with every version through `--amo-metadata`. Screenshots and the icon are managed in the Developer Hub. Compatibility is Firefox only: Firefox for Android has no `menus` API.
- Installs of 0.1.0/0.1.1 from GitHub keep checking `releases/latest/download/updates.json`, which the new releases don't have, so they stay on 0.1.1. The CHANGELOG tells those users to install from AMO once (same ID, so settings are kept).
