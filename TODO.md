# TODO (after v1)

- Right-click support for `<canvas>`, `<video>` frames (current frame), CSS `background-image`, and inline/`<img>` SVG
- MODNet as a fast portrait model (`Xenova/modnet`, Apache-2.0, fp16 13 MB)
- More models (e.g. BiRefNet full, BEN2), subject to license and size checks
- WebP output for downloads (copy stays PNG)
- Optional "Crop to subject" setting (trim transparent margins)
- Site-specific full-resolution resolving (e.g. Google Images preview → original)
- Drop/paste-an-image area in the popup
- Translations: Lithuanian (`lt`) and Russian (`ru`)
- Publishing to the Chrome Web Store and Firefox Add-ons (listings, screenshots, privacy policy URL). Owner decision 2026-12-12: v0.1.0 ships through GitHub Releases only. For an AMO **listed** version, drop `update_url` from the manifest (AMO rejects it there), and the signed `.xpi` on GitHub then can't share a version number with it. For the Chrome Web Store: a developer account ($5), a 1280×800 screenshot set, a justification for `<all_urls>`, and optionally upload automation through the CWS API.
- A demo GIF for the README and the release page
- Moving edge cleanup to WebGPU, if profiling shows it matters

## Deferred during the v1 build

- **Chromium CPU inference gets ~3× slower after the model is reloaded** in the same browser session: 2.2 s per inference on a fresh start, 6.6 s after an unload (for example the 5-minute idle timeout) and reload, even in a new offscreen document. No threads stay busy after the unload, and the reported thread count is still 4. Suspects: Chromium's WASM code cache handing the second instance non-optimized code, or the pthread pool not really starting. Repro in headless Playwright Chromium from the service worker, with Force CPU off (no WebGPU adapter there, so it runs WASM ×4): `url` = a `data:` URL of `tests/golden/fixtures/ball-640x480.png`; `await cwbDebug.run(url)` three times (~2.2 s `timings.inferMs`), `await cwbDebug.unload()`, then `cwbDebug.run(url)` again (~6.6 s) (found during the M9 benchmarks). Firefox (1 thread) is not affected; WebGPU after a reload is unchecked.

- **BiRefNet-lite as a downloadable model**, with the popup Download/progress/SHA-256/Delete flow. The onnx-community fp16 export fails in both browsers: WebGPU kernel errors, and `std::bad_alloc` on WASM. Revisit with an fp32 graph, a lower input resolution, or wasm64. See `docs/DECISIONS.md`.
- **Cross-origin hotlink-protected images on Chromium** (no CORS headers): set `Referer` on the extension's fetch with a `declarativeNetRequest` session rule. This needs the `declarativeNetRequest` permission.
