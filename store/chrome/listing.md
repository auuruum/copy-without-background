# Chrome Web Store listing

What goes into each field of the [developer dashboard](https://chrome.google.com/webstore/devconsole). The store shows plain text, so there's no Markdown in the copy. The name and the summary come from the manifest.

## Store listing

**Description**

```text
Right-click any image on a web page → Remove background → Copy without background or Download without background. You get a full-resolution PNG with a transparent background, on your clipboard or in your downloads folder. Vector (SVG) images aren't supported.

PRIVATE BY DESIGN
The AI model (ISNet) ships inside the extension and runs in your browser. Images are never uploaded. No account, no watermark, no analytics, no remote code.

FAST WITH YOUR GPU
With WebGPU an image usually takes about a second or less; on the CPU, a few seconds or more. WebGPU is on by default in Chrome on Windows, macOS and ChromeOS. The toolbar popup shows which one is in use, and how to turn WebGPU on if it's off.

FEATURES
• Copy or download as PNG with transparency, at the image's original resolution
• Edge cleanup, so hair and soft edges don't keep a halo of the old background
• Picks the largest version of the image the page offers
• Works with images from other domains and images inside iframes
• An in-page progress toast with a queue and cancel
• Settings: Force CPU, Ask where to save

WHY IT NEEDS ACCESS TO ALL WEBSITES
To fetch the image you clicked from whatever site or CDN serves it. The extension does nothing in a tab until you use its menu item there.

Open source (MIT): https://github.com/auuruum/copy-without-background
```

- **Category:** Tools
- **Language:** English
- **Store icon:** `public/icon/128.png`
- **Screenshots:** `store/chrome/1-copy.png` to `5-private.png`, in order
- **Small promo tile:** `store/chrome/promo-440x280.png`
- **Homepage URL:** https://github.com/auuruum/copy-without-background
- **Support URL:** https://github.com/auuruum/copy-without-background/issues
- **Mature content:** no

## Privacy

**Single purpose**

```text
Remove the background from an image the user right-clicks, and copy or download the result as a transparent PNG. All processing happens on the user's device.
```

**contextMenus**

```text
Adds the "Remove background" item, with "Copy without background" and "Download without background", to the right-click menu on images. This is how the user starts the extension.
```

**storage**

```text
Saves the user's settings (Force CPU, Ask where to save) and a running average of processing time, used for the time estimate in the progress toast. Stored locally only.
```

**activeTab**

```text
After the user picks the menu item, gives access to that tab so the extension can find the clicked image and show progress in the page.
```

**scripting**

```text
After the user picks the menu item, injects packaged functions into that tab to find the clicked image and its largest available version, read the image from the page if a direct fetch fails, and show the progress toast. If the user navigates in that tab while a job is still shown, the toast is shown again on the new page. Nothing is injected into other tabs.
```

**downloads**

```text
Saves the resulting PNG when the user picks "Download without background", with a Save As dialog if the user turned that setting on.
```

**clipboardWrite**

```text
Puts the resulting PNG on the clipboard when the user picks "Copy without background".
```

**offscreen**

```text
Runs the packaged AI model in an offscreen document, because an extension service worker can't start the Web Worker that runs it.
```

**Host permission (`<all_urls>`)**

```text
The user can right-click an image on any website, and the image file is often served from a different domain (a CDN) than the page. The extension must fetch that one file to process it. activeTab only covers the page's own origin, so it can't read images from other hosts, and the hosts can't be listed in advance. The extension makes a request only after the user picks its menu item, and only for the clicked image. Images are processed locally and never uploaded.
```

**Remote code:** No, I am not using remote code. The model, ONNX Runtime and its WebAssembly are all in the package.

**Data usage:** tick **Website content** (the extension reads the image the user clicked) and **Web history** (it reads and requests that image's address; it keeps no history). Google's [user data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) counts the URLs of resources a user interacts with as web browsing activity, and requires disclosure even when processing is local. Then tick all three certifications.

**Privacy policy URL:** https://github.com/auuruum/copy-without-background/blob/main/PRIVACY.md

## Distribution

Free, public, all regions.

## Test instructions

No login needed.

```text
1. Open https://en.wikipedia.org/wiki/Cat
2. Right-click a photo > Remove background > Copy without background. Keep the tab focused until the toast says "Copied", then paste into an image editor.
3. Right-click a photo > Remove background > Download without background. A PNG named "<name>-no-bg.png" is saved.
The first run loads the packaged model. Without WebGPU, an image can take several seconds or more.
```
