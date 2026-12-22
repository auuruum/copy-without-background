# Privacy policy

_Last updated: 2026-12-23_

Copy Without Background removes image backgrounds **entirely on your device**. It doesn't collect or store any personal data, and sends none to us. The only thing it requests from the web is the image you clicked, from the site that serves it (see below for what that request can include).

## What happens to your images

- When you choose **Copy without background** or **Download without background**, the extension downloads that one image from the site that serves it. If the page offers several sizes of it (`srcset`), it picks the largest one, which may be a different URL from the one on screen.
- To find that image, the extension reads the image's address and the other sizes the page lists for it, only in the tab where you used the menu.
- The download is an ordinary web request, like the one the page itself makes. The site that serves the image can receive your cookies for that site (some images only load when you're signed in), your IP address and, in some cases, the address of the page you're on. The extension doesn't read or store the cookies.
- The image is processed in your browser by an AI model that ships inside the extension. **Images are never uploaded** to us or to anyone else.
- The result goes to your clipboard or your downloads folder, and is then removed from the extension's memory. If copying fails (Chromium needs the tab to be focused), the result stays in memory for up to 10 minutes so you can click **Click to copy** or **Download instead**, then it's discarded.

## What we don't do

- No analytics, telemetry, crash reporting or tracking.
- No accounts, no ads, and no remote code.
- No network requests except fetching the image you clicked. Update checks are made by the browser itself, against its add-on store, and carry no data about your images. Firefox installs of 0.1.0 and 0.1.1 from GitHub instead check this project's latest GitHub Release for `updates.json`, which GitHub sees like any web request.

## What is stored on your device

Your settings (Force CPU, Ask where to save) and a running average of processing time, which the progress toast uses for its estimate. They're kept in the browser's extension storage and never leave your device. Uninstalling the extension deletes them.

## Permissions

| Permission                               | Why                                                                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Context menus (`contextMenus` / `menus`) | Adds **Remove background** to the right-click menu on images.                                                                                                     |
| Access to all websites (`<all_urls>`)    | Fetches the image you clicked from whatever site or CDN serves it, including images a page can't hand over directly. Nothing is read from pages you don't act on. |
| `activeTab`, `scripting`                 | Finds the image you clicked and shows the progress toast in that tab.                                                                                             |
| `downloads`                              | Saves the result as a PNG.                                                                                                                                        |
| `clipboardWrite`                         | Copies the result as a PNG.                                                                                                                                       |
| `storage`                                | Keeps your settings.                                                                                                                                              |
| `offscreen` (Chromium only)              | Runs the AI model in a hidden extension page, since Chromium's background service worker can't.                                                                   |

## Contact

Questions or concerns: [open an issue on GitHub](https://github.com/auuruum/copy-without-background/issues).
