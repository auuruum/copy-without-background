# TODO (after v1)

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

## Deferred during the v1 build

- **BiRefNet-lite as a downloadable model**, with the popup Download/progress/SHA-256/Delete flow. The onnx-community fp16 export fails in both browsers: WebGPU kernel errors, and `std::bad_alloc` on WASM. Revisit with an fp32 graph, a lower input resolution, or wasm64. See `docs/DECISIONS.md`.
- **Cross-origin hotlink-protected images on Chromium** (no CORS headers): set `Referer` on the extension's fetch with a `declarativeNetRequest` session rule. This needs the `declarativeNetRequest` permission.
