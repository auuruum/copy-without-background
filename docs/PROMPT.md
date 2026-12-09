# Build "Copy Without Background": a browser extension for Firefox and Chromium

You are building a complete, production-quality browser extension from an empty directory, through to a public GitHub repo with CI. Every product decision below was settled in an interview with the owner, so treat Part 2 as the **spec**. Part 3 records technical facts and pitfalls that were researched ahead of time. Items marked **[verify]** are assumptions: check them against current primary sources (official docs, source code, a real run) before you build on them.

Work **autonomously**. Stop and ask the owner only at the three **stop points** in Part 1.

- Working directory: `/home/aurum/extension/copy-without-background`. It's empty apart from this `PROMPT.md`. Keep `PROMPT.md` in the repo at `docs/PROMPT.md`.
- Owner: GitHub user `auuruum` (`gh` is already authenticated; git identity is already configured globally).
- Machine: CachyOS Linux. Node 26, pnpm 12, bun, uv 0.13, Python 3.14, gh 2.106.
- Owner's browsers: **Firefox 161** (primary) and **Helium 0.22.7.1** (Chromium 158, at `/usr/bin/helium-browser`). No Chrome or Chromium is installed; use Playwright's bundled Chromium for automated tests.

---

## Part 1: Working agreement

### Autonomy and stop points

Run the milestones in Part 5 end to end. Make the routine decisions yourself, such as library choice, file layout and naming. Record each meaningful decision in `docs/DECISIONS.md`: the decision, the reason, and any alternatives you rejected.

Stop and ask the owner **only** at these points:

1. **STOP 1: before anything becomes public.** That covers `gh repo create`, the first `git push`, and uploading the `models-v1` release file. Until then, work entirely locally, using the model file from the local cache.
2. **STOP 2: when you need AMO API credentials** for `pnpm sign:firefox`. Ask the owner to create them at https://addons.mozilla.org/developers/addon/api/key/ and put them in `.env` (gitignored; commit a `.env.example`). Continue with other work while you wait.
3. **STOP 3: final handoff.** Use the report format in Part 7.

If a hard constraint makes part of the spec impossible as written (a size limit, a license, a missing browser API), implement the closest alternative that keeps the user-visible intent. Record it in `docs/DECISIONS.md` and flag it in the handoff report. The owner explicitly allowed this, for example for "model inside the extension vs downloaded later".

### Git workflow

- `git init` with default branch `main`. The first commit on `main` is the bare scaffold.
- **Every piece of work goes on its own branch** cut from an up-to-date `main`: `feat/<topic>`, `fix/<topic>`, `chore/<topic>`, `docs/<topic>`, `test/<topic>`, `ci/<topic>`.
- Commit messages follow **Conventional Commits** (`feat: …`, `fix: …`, `chore: …`, `docs: …`, `test: …`, `ci: …`, `refactor: …`). Keep commits small, with each one building.
- Merge back into `main` when the branch is green (lint + typecheck + unit tests + both builds pass). Before the GitHub repo exists, merge locally with `git merge --no-ff` and delete the branch. After it exists, either merge locally and push, or open a PR with `gh pr create`, wait for CI, and `gh pr merge --merge --delete-branch`. The owner is fine with either and doesn't need to approve individual merges.
- `main` always builds and passes tests. History on `main` is append-only (no force-push, no rewriting).
- Gitignored: `node_modules/`, `.output/`, `.wxt/`, the local model cache, `.env`, test artifacts, Playwright reports.

---

## Part 2: Product spec (decided by the owner)

### Identity

| Field | Value |
|---|---|
| Display name | **Copy Without Background** |
| Repo | `auuruum/copy-without-background` (public), **MIT** license |
| Firefox add-on ID | `copy-without-background@auuruum.github.io` |
| Initial version | `0.1.0` |
| Output filename | `<original-basename>-no-bg.png` |
| UI language | English, with **all** user-facing strings in `_locales/en/messages.json` (i18n-ready) |
| Icon | Draw a simple original SVG (scissors over a transparency checkerboard is the suggested idea) and export 16/32/48/96/128 PNGs from it with a script. The owner may replace it later |

### Core behavior

Right-clicking any `<img>` on a web page shows one top-level context-menu item. It opens a submenu:

```
Remove background ▸
    Copy without background
    Download without background
```

- Both browsers allow only **one top-level context-menu item per extension**. If you register two, the browser auto-groups them under the extension name. So create an explicit parent item titled "Remove background" (from `_locales`) with the two children. Menu context: `image` only.
- **Copy without background**: put the cut-out on the system clipboard as **PNG with transparency** at the **original pixel size**.
- **Download without background**: save the cut-out as `<name>-no-bg.png` **silently into the Downloads folder** by default, or with a Save As dialog when the "Ask where to save" setting is on. On a name collision, uniquify the filename; never overwrite.
- Processing is **100% on-device**. Images are never uploaded anywhere, there's no account, no watermark and no telemetry.

### Source image selection

- Process the **largest version the page offers** for the clicked element: the biggest `srcset` candidate, `currentSrc`, or `src`, whichever is largest. No site-specific tricks in v1.
- Supported inputs: raster images (JPEG, PNG, WebP, AVIF, GIF (first frame), BMP, ICO), including `data:` and `blob:` URLs. For SVG images, show a clear "SVG isn't supported yet" message (it's in TODO).

### AI models

- **Runtime:** onnxruntime-web. **WebGPU first, WASM (CPU) fallback**, detected at runtime in the context that actually runs inference.
- **Default model: ISNet general-use, fp16, bundled inside the extension** (~88 MB). Works offline right after install.
- **Optional model: BiRefNet-lite, fp16** (~115 MB, MIT, better edges on hair and fine detail). It isn't bundled (see the size budget in Part 3). The settings popup offers **[Download]**, which fetches from Hugging Face at a **pinned commit**, shows a progress bar, verifies the **SHA-256**, and stores it in the browser. There's also **[Delete]**. The selected model persists.
- The model architecture must be **pluggable**: a model is a descriptor (id, display name, size, license, input size, normalization, output post-processing, source: bundled or downloadable, URL, sha256). Adding MODNet later should mean writing one descriptor.
- **Memory:** load the model lazily on first use, and **unload it after 5 minutes idle** to free its ~300–500 MB of RAM. The first run after idle shows a "Loading model…" stage.

### Output quality

- The output has exactly the **source's original dimensions** (no automatic crop).
- **Edge color cleanup (foreground color decontamination)**: semi-transparent edge pixels such as hair or motion blur get their color re-estimated, so no halo of the old background shows through.
- If an image exceeds what the browser can handle in memory or canvas size, fail with a clear message in the toast. Never crash the extension or silently downscale.

### Feedback UI (in-page toast)

- Inject it **only on demand** when the user uses the menu. Render it in **Shadow DOM** so page CSS can't leak in or out, and so the toast leaves the page's layout and behavior untouched.
- Position: **bottom-right**. Follows `prefers-color-scheme` and respects `prefers-reduced-motion`.
- Per-job stages: *Fetching image → Loading model (first run) → Removing background → Cleaning edges → Copied ✓ / Saved ✓ / Error*.
- **Queue:** right-clicking several images in a row queues them. Inference runs one at a time, each job has its own row in the toast, and each row has a **cancel ✕**. Cancel removes a queued job. For a running job, discard its result at the next stage boundary.
- When running on **CPU**, every job row shows one small line: *"No GPU acceleration — this may take ~15 s"* (with the estimate computed from real measurements if you can).
- **Success** rows close themselves after **~4 s**. **Errors stay** until closed and give a human-readable reason (e.g. "The site blocked access to this image").
- **Pages where the extension can't inject** (Firefox `about:` pages, `addons.mozilla.org`, the PDF viewer, `view-source:`, the Chrome Web Store, `chrome://` pages): fall back to the **toolbar badge** for progress and result (e.g. `…`, `✓`, `!`), scoped to that tab.
- **Copy fallback (Chromium):** if the clipboard write fails, for example because the user switched tabs while it was processing, the toast row shows **[Click to copy]**, which writes the clipboard on that user gesture, and **[Download instead]**.

### Settings popup (toolbar action)

Plain TypeScript and CSS, no UI framework. Follows light/dark theme. Contents:

- **Model:** a list of models with size, a quality-vs-speed hint, a selected state, and for downloadable models **[Download] / progress bar / [Delete]**.
- **Acceleration:** a status line, either "⚡ GPU (WebGPU)" or "🐢 CPU only — slower", plus a setting with **Auto** (default) and **Force CPU**, for when a GPU driver gives broken output. When on CPU, an expandable explanation shows **how to enable WebGPU** in Firefox and in Helium/Chromium on Linux. **[verify]** the current steps for Firefox 161 and Chromium 158 on Linux, since flags and defaults change between releases.
- **Downloads:** an "Ask where to save" checkbox (default off).
- A footer with the version and a link to the repo.

Settings live in `browser.storage.local`.

### Permissions (accepted by the owner)

`contextMenus` (`menus` on Firefox), `downloads`, `storage`, `activeTab`, `scripting`, `clipboardWrite`, `offscreen` (Chromium only), and host permission `<all_urls>`, which is needed to fetch images from any CDN. Request nothing beyond what the implementation actually uses, and justify each one in the README and `PRIVACY.md`.

### Browsers

- **Firefox is the primary target.** `strict_min_version: "140.0"`, plus `browser_specific_settings.gecko.data_collection_permissions: { required: ["none"] }`.
- **Chromium** (Chrome, Helium, Edge, Brave) is a fully supported build, tested by Playwright and manually by the owner in Helium.
- One codebase, built per browser with **WXT**, **MV3** for both.

---

## Part 3: Technical reference, facts and pitfalls

These were researched on 2026-12-10. Items marked **[verify]** must be confirmed before you rely on them. Record the confirmation or correction in `docs/DECISIONS.md`.

### Licensing

The whole repo stays MIT-compatible, so every dependency and model has a **permissive license** (MIT, Apache-2.0, BSD, ISC). Add a CI license check (e.g. `license-checker-rseidelsohn` or `pnpm licenses list`) that fails on copyleft licenses. Ship `THIRD_PARTY_NOTICES.md` (ISNet/DIS Apache-2.0, BiRefNet MIT, onnxruntime MIT, and anything else bundled).

- **ISNet weights: take them from the original Apache-2.0 lineage.** Use rembg's `isnet-general-use.onnx` (GitHub release `danielgatis/rembg` tag `v0.0.0`, fp32, ~179 MB). Upstream is `xuebinqin/DIS`, Apache-2.0. Two look-alike sources are **AGPL-3.0** and stay out of this project: the Hugging Face repo `onnx-community/ISNet-ONNX` and the npm package `@imgly/background-removal`. Implement preprocessing and post-processing yourself on top of `onnxruntime-web`.
- **BiRefNet-lite:** `onnx-community/BiRefNet_lite-ONNX`, `onnx/model_fp16.onnx` (~115 MB), MIT (upstream `ZhengPeng7/BiRefNet`, MIT). Pin the download URL to a **commit SHA** (`https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/<commit>/onnx/model_fp16.onnx`) and hard-code its SHA-256.
- RMBG-1.4/2.0 (BRIA) are CC BY-NC, so they aren't usable here. MODNet (`Xenova/modnet`, Apache-2.0, fp16 13 MB, portraits only) is a TODO.

### Model preparation pipeline (repo side)

The bundled fp16 model is 88 MB. GitHub rejects files over 100 MB and Git LFS bandwidth is limited, so:

- `scripts/models/convert-isnet.py`, run with `uv run` and PEP 723 inline deps: download rembg's fp32 `isnet-general-use.onnx`, verify its SHA-256, convert to fp16 (`onnxconverter-common`, `keep_io_types=True`) **[verify]** that this runs correctly on both the WebGPU and WASM execution providers, and print the output SHA-256. This runs once, by you; the result gets uploaded as an asset of the GitHub Release **`models-v1`** on the owner's repo (after STOP 1).
- `scripts/fetch-models.ts`, run automatically from `postinstall` and before `dev`/`build`: download the pinned `models-v1` asset into a gitignored cache, **verify SHA-256**, and skip the download if the cached file already matches. Before the repo exists, it uses the locally converted file. It has to work for AMO reviewers who build from the source zip, so document it in the README's build section.
- **Golden reference test:** generate reference masks for a set of fixture images with the **rembg Python reference** (`uv run`, pinned rembg). Commit the small fixtures and the reference masks (downscaled PNGs are fine). A Node test runs **your TypeScript pre/post-processing + `onnxruntime-node`** on the same images and asserts **IoU ≥ 0.98** against the reference (thresholded at 0.5). It also checks fp16 against fp32. This is what proves the implementation is correct. Fixtures must be freely licensed (generate them, or use CC0/public domain; record sources).

### ISNet I/O (from rembg's `dis_general_use.py` + `base.py`) [verify against current source]

- Input: RGB, resized to **1024×1024** (aspect ratio is not preserved), Lanczos in the reference (bilinear or area in the browser is fine if the golden test passes). Pixels scaled to 0–1 by dividing by the max pixel value, normalized with **mean (0.5, 0.5, 0.5), std (1.0, 1.0, 1.0)**, NCHW float tensor.
- Output: take `outputs[0][:, 0, :, :]`, **min-max normalize** to 0–1, then resize the mask back to the original size.
- BiRefNet-lite: 1024×1024, ImageNet mean/std. Check whether the ONNX graph already applies sigmoid **[verify]**.

### Edge cleanup

Recommended: **blur-fusion foreground estimation** (Forte & Pitié, "Approximate Fast Foreground Colour Estimation", ICIP 2021): two passes of box-blur-based estimation (large radius ≈ 90, then small radius ≈ 6), O(n) with separable box blurs, simple to write in TypeScript and portable to WebGPU later. It re-colors edge pixels from the estimated foreground, which is the "hair recolor" effect. Unit-test it on synthetic images (a known foreground composited over a known background, so the recovered color error must drop below a threshold).

### Size budget

- AMO limit: **200 MB per uploaded file** **[verify]**. Budget: ISNet fp16 (~88 MB) + onnxruntime-web WASM/WebGPU binaries (~27 MB for the threaded asyncify/JSEP build) + code ≈ 120 MB. That's why BiRefNet-lite is a download, not bundled.
- Ship only the ORT binaries you actually load. Serve them from the extension package with `ort.env.wasm.wasmPaths` pointing at the extension URL. Everything executable comes from the package itself, which both stores require for MV3 (no remote code). Downloaded **model weights are data**, which is allowed, but say so in `PRIVACY.md` and the AMO notes.

### Architecture per browser [verify each]

- **Firefox MV3** background is an **event page** (`background.scripts`, with DOM), and there's **no offscreen API**. Run inference in a dedicated Worker owned by the background page, or in the page itself if Workers lack WebGPU in Firefox **[verify WebGPU-in-Worker support]**. Keep the event page alive while jobs are queued or running (it can suspend when idle), and the idle unload timer must fit that lifecycle.
- **Chromium MV3** background is a **service worker**: no DOM, no `URL.createObjectURL`, no `navigator.clipboard`. Run inference in an **offscreen document** (and a Worker inside it if beneficial), and create download `blob:` URLs there.
- Put inference behind one **engine interface** (`load(modelId, backend)`, `run(imageData) → mask`, `unload()`, progress events) with per-browser hosts, so the pipeline code is shared.
- onnxruntime-web needs `'wasm-unsafe-eval'` in `content_security_policy.extension_pages`. Multi-threaded WASM needs `SharedArrayBuffer`, which needs cross-origin isolation (`cross_origin_embedder_policy` / `cross_origin_opener_policy` manifest keys) **[verify support in each browser for extension pages]**. If isolation is unavailable, fall back to `numThreads = 1` and measure.
- WebGPU + fp16 needs the `shader-f16` adapter feature. Detect it, and choose the CPU path or an fp32 cast when it's missing **[verify what ORT does automatically]**.
- **Firefox MV3 host permissions:** **[verify]** whether Firefox 161 grants `host_permissions` at install or treats them as user-optional. If optional, add a first-run onboarding step (popup and toast) that calls `permissions.request` so the extension works for the user.

### Finding the clicked image

- Firefox: `menus.onClicked` gives `info.targetElementId`. In a script injected into that frame, `browser.menus.getTargetElement(targetElementId)` returns the exact `<img>`, from which you read `srcset`/`currentSrc`.
- Chromium: there's no `targetElementId`. Use a tiny always-on content script that records the last `contextmenu` target (cheap, no UI), or match `currentSrc`/`src` against `info.srcUrl` in an on-demand injected script. Handle `info.frameId` so iframes work.

### Fetching the image (fallback chain) [verify per browser]

1. Background or offscreen `fetch(url)` using the extension's host permissions (works around CORS).
2. If the site blocks it (hotlink protection often needs a `Referer` or cookies), fetch from the **content script in the page's frame**.
3. `blob:` URLs only resolve inside the page that created them, so read them from the content script.
4. Last resort: draw the already-loaded `<img>` to a canvas in the page, if the canvas isn't tainted.

Transfer the bytes to the engine as `ArrayBuffer`/`Blob` and decode with `createImageBitmap`. Each failure mode gets its own clear toast message.

### Clipboard [verify]

- **Firefox:** `browser.clipboard.setImageData(arrayBuffer, "png")` from the background, with the `clipboardWrite` permission. It works even if the user switched tabs. Verify that transparency survives pasting into common Linux apps (GIMP, Krita, LibreOffice, a browser text field); record the results in `docs/TESTING.md`.
- **Chromium:** the service worker has no clipboard, and an offscreen document isn't focused, so `navigator.clipboard.write` fails there (its `execCommand('copy')` only handles text). Write `new ClipboardItem({ 'image/png': blob })` **from the content script in the focused page**. If that fails (not focused, no permission), show the [Click to copy] / [Download instead] fallback from Part 2.

### Downloads

`downloads.download({ url, filename, saveAs, conflictAction: 'uniquify' })`. Revoke `blob:` URLs only **after** the download completes (`downloads.onChanged` → `complete`/`interrupted`), because Firefox fails when they're revoked early. Derive the filename from `Content-Disposition`, then the URL path. Strip the query string, swap the extension for `.png`, sanitize characters that are illegal on Windows/macOS/Linux, cap the length, and use `image-no-bg.png` for `data:`/`blob:` without a name. Unit-test this thoroughly.

### WXT specifics

- Configure per-browser manifest differences in `wxt.config.ts`: the Firefox `gecko` settings and Chromium `offscreen`.
- `wxt zip -b firefox` also produces the **sources zip** AMO needs for bundled code **[verify]**.
- Use WXT's `browser` API wrapper consistently.

---

## Part 4: Tooling and repo layout

- **Stack:** WXT, TypeScript `strict`, pnpm, `onnxruntime-web` (and `onnxruntime-node` for tests only).
- **Quality:** oxlint (no warnings) + Prettier; `tsc --noEmit`; **Vitest** unit tests; **Playwright** e2e on Chromium; `web-ext lint` on the Firefox build with zero errors.
- **Scripts** in `package.json`: `dev`, `dev:firefox`, `build`, `build:firefox`, `zip`, `zip:firefox`, `lint`, `format`, `typecheck`, `test`, `test:e2e`, `test:golden`, `fetch-models`, `icons`, `sign:firefox` (`web-ext sign --channel=unlisted` using `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` from `.env`, output to `artifacts/`).
- **Layout:** follow WXT conventions, with domain logic in plain, testable modules that are independent of the browser APIs: `src/lib/{models,pipeline,image,matting,filenames,queue,settings}`, and thin entrypoints in `src/entrypoints/{background,offscreen,popup,content}`.
- **Docs:** `README.md` (what it does, a GIF or screenshot placeholder, install for Firefox (signed `.xpi` and temporary dev install) and Helium (Load unpacked), dev commands, build-from-source including model fetching, an architecture overview diagram, permissions with justifications, measured performance on GPU vs CPU), `TODO.md`, `PRIVACY.md`, `CHANGELOG.md` (Keep a Changelog), `LICENSE` (MIT, owner `auuruum`), `THIRD_PARTY_NOTICES.md`, `docs/DECISIONS.md`, `docs/TESTING.md` (automated coverage + manual checklist), `docs/PROMPT.md` (this file).

### CI (GitHub Actions)

- On push to any branch and on PRs: install (with the models fetched and cached via `actions/cache` keyed on the SHA-256), lint, typecheck, unit tests, golden test, both builds, `web-ext lint`, license check, and Playwright e2e on Chromium (headless, with extensions enabled).
- On tag `v*`: build and attach `copy-without-background-<v>-chrome.zip`, `copy-without-background-<v>-firefox.zip`, and the Firefox **sources zip** to a GitHub Release, with release notes taken from `CHANGELOG.md`.

---

## Part 5: Milestones

Each milestone is its own branch (or several), merged to `main` when its **done when** holds. Run them in order. Later milestones may revise earlier code.

**M0: Verify assumptions.** Work through every **[verify]** in Part 3 using current official docs, source code, or a minimal spike, including the WXT, onnxruntime-web and Playwright versions current today.
*Done when:* `docs/DECISIONS.md` lists every [verify] item as confirmed or corrected, with a source link or spike result, and the architecture in Part 3 is adjusted wherever reality differs.

**M1: Scaffold.** WXT + TS strict + pnpm + oxlint + Prettier + Vitest, icons script and SVG icon, `_locales/en`, LICENSE, a README skeleton, and `TODO.md` seeded from Part 6. Create the parent menu and the two child items with placeholder handlers.
*Done when:* `pnpm build` and `pnpm build:firefox` succeed, `web-ext lint` passes, and the menu appears on images in Playwright Chromium and in a Firefox dev run (`pnpm dev:firefox`).

**M2: Model pipeline.** Conversion script, `models-v1` asset prepared locally, `fetch-models` with SHA-256, model descriptors, TypeScript pre/post-processing, golden test with rembg reference masks.
*Done when:* `pnpm test:golden` passes with IoU ≥ 0.98 on every fixture for ISNet fp16, and the fp16 vs fp32 comparison passes.

**→ STOP 1** (it can come here or later, whichever is convenient): ask to create the public repo, push, and upload `models-v1`. After approval, wire `fetch-models` to the release URL and get CI green.

**M3: Inference engine.** Per-browser hosts (offscreen doc on Chromium, background page or worker on Firefox), WebGPU detection → WASM fallback, Force CPU setting, lazy load, 5-minute idle unload, progress events.
*Done when:* a debug path runs ISNet in both builds, the reported backend is correct, measured timings are logged, and the model memory is released after idle (verified with the browser's task manager or memory tools).

**M4: Image acquisition.** Clicked element resolution (Firefox `targetElementId`, Chromium contextmenu tracking), largest-srcset selection, the fetch fallback chain, decode, SVG and oversize handling.
*Done when:* unit tests cover srcset selection and filename derivation, and the e2e fixture page (served by the test server) succeeds for: a same-origin image, a cross-origin image, a `srcset` image, a `data:` image, a `blob:` image, a hotlink-protected image (server checks `Referer`), and an image inside an iframe.

**M5: Post-processing.** Mask upscaling to the original size, blur-fusion edge cleanup, PNG encode.
*Done when:* output dimensions equal input dimensions in tests, the synthetic decontamination test passes, and a 6000×4000 image processes without crashing in both builds.

**M6: Outputs.** Copy (Firefox `setImageData`, Chromium in-page `ClipboardItem` + fallback), download (silent/Save As, uniquify, blob URL lifecycle).
*Done when:* e2e reads back a PNG with an alpha channel from the clipboard in Chromium, the file lands in the downloads dir with the correct name, and Firefox copy and download work in a manual dev run (record it in `docs/TESTING.md`).

**M7: UI.** Shadow-DOM toast (stages, queue, cancel, CPU warning line, auto-hide success, sticky errors, Chromium copy fallback buttons), badge fallback on restricted pages, settings popup (model list with BiRefNet-lite download/progress/SHA verify/delete, acceleration status, how-to-enable-WebGPU, Force CPU, Ask where to save).
*Done when:* e2e covers queueing 3 images, cancelling one, the BiRefNet-lite download flow (mocked server serving a small fake model with a matching hash, plus a corrupt one that must be rejected), and switching model and settings. Screenshots of the toast and popup in light and dark mode are saved under `docs/screenshots/`.

**M8: Hardening.** Error messages for every failure path, toast accessibility (`role="status"`/`aria-live`, keyboard-reachable buttons, focus behavior), behavior across navigation and tab close mid-job, the extension context reloading mid-job, and memory leaks (object URLs, ImageBitmaps, tensors).
*Done when:* every error path in the pipeline maps to a tested, human-readable message, and a 20-image soak run in Chromium e2e finishes with stable memory.

**M9: Docs, CI, signing.** All docs from Part 4 completed with real measured numbers, CI and release workflows, `sign:firefox` script.
*Done when:* CI is green on `main`. **→ STOP 2** to get the AMO keys, then `pnpm sign:firefox` produces a signed unlisted `.xpi` in `artifacts/` (never committed).

**M10: Release candidate.** Bump to `0.1.0` in CHANGELOG, tag `v0.1.0`, and let the release workflow publish the GitHub Release with all three zips (plus the signed `.xpi` attached manually if available).
*Done when:* the GitHub Release exists with its assets. **→ STOP 3**, handoff.

---

## Part 6: `TODO.md` seed (future work, out of scope for v1)

- Right-click support for `<canvas>`, `<video>` frames (current frame), CSS `background-image`, and inline/`<img>` SVG
- MODNet as a fast portrait model (`Xenova/modnet`, Apache-2.0, fp16 13 MB)
- More models (e.g. BiRefNet full, BEN2), subject to license and size checks
- WebP output for downloads (copy stays PNG)
- Optional "Crop to subject" setting (trim transparent margins)
- Site-specific full-resolution resolving (e.g. Google Images preview → original)
- Drop/paste-an-image area in the popup
- Translations: Lithuanian (`lt`) and Russian (`ru`)
- Publishing to the Chrome Web Store and Firefox Add-ons (listings, screenshots, privacy policy URL)
- Moving edge cleanup to WebGPU, if profiling shows it matters
- Anything you deferred during the build, with its reason

---

## Part 7: Definition of done and handoff report

**Done** means all of the following hold, each checked by you rather than assumed:

- Every milestone's *done when* holds, with no open [verify] items in `docs/DECISIONS.md`.
- `main` is green in CI, and `v0.1.0` is released with the chrome zip, firefox zip and sources zip.
- The repo contains only permissive licenses, and `THIRD_PARTY_NOTICES.md` is complete.
- The Firefox `.xpi` total size and the Chromium zip size are recorded in the README, with the Firefox package under 200 MB.
- `TODO.md` holds Part 6 plus everything you deferred.

**At STOP 3, report to the owner:**

1. **What was built**: a short feature list, and the links to the repo and release.
2. **Deviations from the spec**: each with its reason (from `docs/DECISIONS.md`).
3. **Measured performance**: ISNet and BiRefNet-lite, GPU vs CPU, on this machine, in both browsers where measurable.
4. **How to install**: Firefox (signed `.xpi`, or temporary install if signing is pending) and Helium (Load unpacked from `.output/chrome-mv3`), in exact steps.
5. **Manual test checklist** for the owner in Firefox 161 and Helium. Copy it from `docs/TESTING.md` and include at least: copy and paste into GIMP/Krita/LibreOffice and a chat app; download with the setting on and off; queue and cancel; a CPU-only run (Force CPU) showing the warning; the BiRefNet-lite download/select/delete cycle; a restricted page showing the badge fallback; and a hotlink-protected site.
6. **Known issues**, plus anything that needs the owner's action.
