Copy Without Background removes image backgrounds on the user's device with the ISNet model (Apache-2.0) running in onnxruntime-web 1.31.1 (MIT). Nothing is uploaded. There is no remote code, analytics or account.

Source: https://github.com/auuruum/copy-without-background (also attached as the sources zip).

Build (Linux, Node 22+, pnpm via corepack):

    corepack enable
    pnpm install --frozen-lockfile   # also downloads the model, see below
    pnpm zip:firefox                 # → .output/copy-without-background-<version>-firefox.zip

The model file (models/isnet-general-use-fp16.onnx, 87 MB) isn't in the sources zip because of its size. `pnpm install` downloads it from the project's GitHub release `models-v1` and checks its SHA-256 (scripts/fetch-models.ts). It's data (network weights), not code. To rebuild it from the original rembg ISNet export: `uv run scripts/models/convert-isnet.py`.

Third-party code in the package, unmodified: `ort/ort.bundle.min.mjs` and `ort/ort-wasm-simd-threaded.jsep.wasm` from the npm package onnxruntime-web@1.31.1 (`dist/`).

Expected `web-ext lint` warnings (0 errors):

- KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION: `data_collection_permissions` needs Firefox for Android 142. The add-on is desktop-only (Firefox for Android has no `menus` API), so this doesn't apply.

- UNSAFE_VAR_ASSIGNMENT ×2: computed `import()`. One is ours, loading the packaged `ort/ort.bundle.min.mjs` by extension URL; the other is inside ORT, loading its own packaged files.
- DANGEROUS_EVAL ×1: a `new Function` in ORT's Emscripten glue. The CSP has no 'unsafe-eval' (only 'wasm-unsafe-eval' to compile the packaged WebAssembly), so that path can't run.

Permissions: menus (the right-click item), storage (settings), activeTab + scripting (find the clicked image and show progress in the page), downloads (save the PNG), clipboardWrite (copy the PNG), <all_urls> host access (fetch the clicked image from whatever site or CDN serves it, without CORS limits).
