# Copy Without Background

Right-click any image on a web page to **copy** or **download** it with the background removed. Everything runs on your device: images are never uploaded, and there's no account, watermark or telemetry.

## Install

- **[Chrome Web Store](https://chromewebstore.google.com/detail/copy-without-background/dolfdhdhbegiiogfpibkbbfoejimkocf)** for Chrome, Brave, Edge, Helium and other compatible Chromium browsers
- **[Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/copy-without-background/)** for Firefox 140 or newer

Both stores provide automatic updates. If you previously loaded the extension unpacked, disable that copy before installing from the Chrome Web Store to avoid duplicate menu items.

<details>
<summary>Manual installation and local builds</summary>

**Chromium**

1. Download `copy-without-background-<version>-chrome.zip` from the [latest release](https://github.com/auuruum/copy-without-background/releases/latest) and unzip it into a folder you'll keep. The browser loads the extension from there.
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder (the one that contains `manifest.json`). For a build of your own, select `.output/chrome-mv3`.

To update, unzip the new version into the same folder and click ↻ (reload) on the extension's card.

**Firefox**

Open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** and select `copy-without-background-<version>-firefox.zip` or `.output/firefox-mv3/manifest.json`. Firefox removes temporary add-ons when it restarts.

</details>

## How to use

Right-click an image and choose **Remove background** → **Copy without background** or **Download without background**. The result is a PNG with a transparent background.

An on-page notification shows progress. On restricted pages, check the extension’s toolbar badge for status. Open the toolbar popup to check whether the extension is using your GPU or to change settings.

<p>
  <img src="docs/screenshots/toast-light.png" alt="The progress toast in a web page" width="400">
  <img src="docs/screenshots/popup-light.png" alt="The settings popup" width="300">
</p>

### GPU acceleration (WebGPU)

With WebGPU the model takes about 0.1–0.25 s per image, and on the CPU 2–8 s. WebGPU is on by default in Chrome on Windows, macOS and ChromeOS (and on Linux with Intel Gen12+ GPUs), and in Firefox on Windows and on Apple-silicon Macs. Elsewhere, turn it on yourself:

- **Firefox:** `about:config` → set `dom.webgpu.enabled` to `true` → restart Firefox.
- **Chromium:** `chrome://flags` → enable **Unsafe WebGPU Support** (`#enable-unsafe-webgpu`) and, on Linux, **Vulkan** (`#enable-vulkan`) → relaunch. `chrome://gpu` should then list WebGPU as hardware accelerated.

The popup shows these steps too, and **Force CPU** is there in case a GPU driver produces broken results.

## Performance

Measured on 2026-12-12 on Linux with a Ryzen 7 7700X and an RTX 4060, ISNet fp16. "Mask ready" is one warm run on a 1600×900 photo: decode, pre-processing, inference and mask upscaling. Edge cleanup and PNG encoding come on top and grow with the image size. Loading the model happens once and stays cached until 5 minutes of inactivity.

| Browser                    | Backend              | Model load | Inference | Mask ready |
| -------------------------- | -------------------- | ---------- | --------- | ---------- |
| Helium 0.22 (Chromium 158) | WebGPU               | 1.0–1.5 s  | 0.10 s    | 0.3 s      |
| Firefox 161                | WebGPU               | 0.4–0.6 s  | 0.23 s    | 0.36 s     |
| Chromium 159 (headless)    | CPU, WebAssembly × 4 | 0.4 s      | 2.2 s     | 2.3 s      |
| Helium 0.22 (Chromium 158) | CPU, WebAssembly × 4 | 0.8–1.0 s  | 3.6 s     | 3.8 s      |
| Firefox 161                | CPU, WebAssembly × 1 | 0.3 s      | 7.8 s     | 7.9 s      |

Inference always runs at 1024×1024, so its time doesn't depend on the image size. A 6000×4000 photo takes about 4.4 s end to end on Firefox with WebGPU, mostly edge cleanup and PNG encoding. Firefox runs WebAssembly on one thread because extension pages there can't be cross-origin isolated. The Helium CPU row was measured after the model had been unloaded and reloaded, which is slower on Chromium (a known issue, see [TODO.md](TODO.md)).

### Package size

| Package                        | Size    |
| ------------------------------ | ------- |
| Chromium zip                   | 89.1 MB |
| Firefox zip                    | 89.1 MB |
| Firefox `.xpi` (signed, 0.0.1) | 95.6 MB |
| Unpacked (both)                | 115 MB  |

The AMO limit is 200 MB per file, and CI fails above it (`pnpm check:size`). Most of the size is the model (87 MB) and the ONNX Runtime WebAssembly binary (28 MB).

## Permissions

| Permission                                    | Why                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `contextMenus` (Chromium) / `menus` (Firefox) | The **Remove background** item on images.                                                                                |
| `<all_urls>` host access                      | Fetch the clicked image from whatever site or CDN serves it, without CORS limits. Pages you don't act on aren't touched. |
| `activeTab`, `scripting`                      | Find the clicked image (largest `srcset` candidate) and show the progress toast in the page.                             |
| `downloads`                                   | Save the PNG, silently or with a Save As dialog.                                                                         |
| `clipboardWrite`                              | Copy the PNG.                                                                                                            |
| `storage`                                     | Settings and the CPU time estimate.                                                                                      |
| `offscreen` (Chromium only)                   | The model runs in an offscreen document, because a Chromium service worker can't start the Worker that runs it.          |

The CSP adds `'wasm-unsafe-eval'` so ONNX Runtime can compile its packaged WebAssembly. No code is loaded from the network. See [PRIVACY.md](PRIVACY.md).

## Architecture

```mermaid
flowchart LR
  menu[Context menu click] --> bg
  subgraph bg[Background: service worker / Firefox event page]
    queue[Job queue] --> acquire[Acquire image<br/>srcset, fetch fallbacks]
  end
  acquire -->|image bytes| host
  subgraph host[Inference host: offscreen document / Firefox background page]
    engine[Engine<br/>lazy load, 5 min idle unload] --> worker
    subgraph worker[Inference worker]
      ort[ONNX Runtime Web<br/>WebGPU → WASM fallback] --> post[Mask upscale<br/>blur-fusion edge cleanup<br/>PNG encode]
    end
  end
  post -->|PNG| out[Clipboard / Downloads]
  bg <-->|progress, cancel| toast[In-page toast<br/>shadow DOM]
  bg -. restricted pages .-> badge[Toolbar badge]
```

- `src/lib/` holds browser-independent modules: `pipeline` (tensors, errors), `engine`, `host`, `acquire`, `image`, `matting`, `jobs`, `output`, `filenames`, `settings`, `ui`.
- `src/entrypoints/` holds thin entrypoints: `background`, `offscreen`, `inference-worker`, `toast`, `popup`.
- The reasoning behind each choice is in [docs/DECISIONS.md](docs/DECISIONS.md), and the test coverage and manual checklist in [docs/TESTING.md](docs/TESTING.md).

## Development

Requires Node ≥ 22 and pnpm.

```sh
pnpm install
pnpm dev            # Chromium
pnpm dev:firefox    # Firefox
pnpm build && pnpm build:firefox
pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e
pnpm check:licenses && pnpm check:size
```

## Build from source

The ISNet model (~90 MB) is not stored in git. `pnpm install`, `pnpm build` and `pnpm dev` run `pnpm fetch-models` first. It downloads the `models-v1` release asset, verifies its SHA-256, caches it in `.cache/models/` and copies it to `public/models/`. If the cached file already matches the hash, nothing is downloaded.

To rebuild the model yourself: `uv run scripts/models/convert-isnet.py`. It downloads rembg's fp32 ISNet, converts it to fp16 and prints the SHA-256.

Golden test: `pnpm test:golden`. It also fetches the fp32 model. It compares the TypeScript pipeline against rembg reference masks (`uv run scripts/models/golden-reference.py`).

## Releasing

1. Move the `[Unreleased]` entries in `CHANGELOG.md` under a new `## [x.y.z]` heading and set `version` in `package.json`.
2. Tag `vx.y.z` and push the tag. The release workflow builds the Chromium, Firefox and sources zips, submits the Firefox build to AMO as a listed version (with the sources zip, the reviewer notes and the listing from `store/amo-listing.json`) when the `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` repository secrets are set, and publishes the GitHub Release. Mozilla reviews the version and publishes it on AMO, usually within a few days.

Only the tag workflow submits to AMO (`scripts/sign-firefox.ts` refuses to run anywhere else): AMO takes each version number once, and a second submitter could put different code under the tag's version.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
