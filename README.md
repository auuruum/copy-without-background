<p align="center">
  <img src="assets/icon.svg" alt="" width="96">
</p>

<h1 align="center">Copy Without Background</h1>

<p align="center">
  Right-click any image on a web page to copy or download it as a transparent PNG.<br>
  Free, open source, and it runs entirely on your device.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/copy-without-background/dolfdhdhbegiiogfpibkbbfoejimkocf"><img src="docs/images/store-chrome.svg" alt="Available in the Chrome Web Store" width="232"></a>
  <a href="https://addons.mozilla.org/en-US/firefox/addon/copy-without-background/"><img src="docs/images/store-firefox.svg" alt="Get it from Firefox Add-ons" width="232"></a>
</p>

<p align="center">
  <img src="store/chrome/1-copy.png" alt="A photo of a ginger cat, half on its original yellow background and half cut out" width="100%">
</p>

## How it works

1. Right-click an image and open **Remove background**.
2. Choose **Copy without background** or **Download without background**.
3. Paste the cutout anywhere, or find it in your downloads.

<p align="center">
  <img src="store/chrome/2-menu.png" alt="Remove background in the right-click menu, with the copy and download items" width="49%">
  <img src="store/chrome/3-edges.png" alt="Clean cutouts of a cat, a plant and a chair next to the original photos" width="49%">
  <img src="store/chrome/4-paste.png" alt="Cutouts of a cat, an armchair and a plant pasted into one scene" width="49%">
  <img src="store/chrome/5-private.png" alt="The settings popup: the AI model is built in, with no uploads, account or watermark" width="49%">
</p>

## Install

| Browser                                         | Get it from                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Chrome, Edge, Brave and other Chromium browsers | [Chrome Web Store](https://chromewebstore.google.com/detail/copy-without-background/dolfdhdhbegiiogfpibkbbfoejimkocf) |
| Firefox 140 or newer                            | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/copy-without-background/)                            |

Updates arrive automatically. If you loaded the extension by hand before, remove that copy first, or you'll see the menu items twice.

You can also [load a build by hand](docs/DEVELOPMENT.md#loading-a-build-by-hand).

## Privacy

The AI model ships inside the extension, so your images are never uploaded. There's no account, no telemetry and no watermark. The [privacy policy](PRIVACY.md) covers the details and explains each permission.

## Make it faster

With a GPU, the model takes about 0.1–0.25 s per image. On the CPU it takes 2–8 s. The extension uses the GPU whenever the browser offers WebGPU, and its toolbar popup shows which one you're on.

<details>
<summary><b>Turn on WebGPU if the popup says CPU</b></summary>

- **Firefox:** open `about:config`, set `dom.webgpu.enabled` to `true` and restart Firefox.
- **Chromium:** open `chrome://flags`, enable **Unsafe WebGPU Support** and, on Linux, **Vulkan**, then relaunch.

If a GPU driver produces broken results, choose **Force CPU** in the popup.

</details>

## Development

Requires Node 22 or newer and pnpm.

```sh
pnpm install        # also downloads the model (~90 MB)
pnpm dev            # Chromium
pnpm dev:firefox    # Firefox
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers building, architecture, benchmarks and releases. Found a bug? [Open an issue](https://github.com/auuruum/copy-without-background/issues).

## License

[MIT](LICENSE). Third-party licenses are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
