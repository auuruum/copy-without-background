# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.3] - 2026-12-13

### Fixed

- Products photographed on a white background no longer keep a white patch where their shadow was: the soft shadow under the subject now becomes transparent.

## [0.1.2] - 2026-12-13

### Changed

- Firefox: the add-on is now on [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/copy-without-background/) and updates from there. Installs of 0.1.x from GitHub don't update on their own anymore: install it from Firefox Add-ons once, and your settings are kept.

## [0.1.1] - 2026-12-12

### Fixed

- Images on a flat background (logos, icons, cartoon art) no longer lose parts of the subject that are close to the background color, such as a white chin on an off-white background.

## [0.1.0] - 2026-12-12

### Added

- Right-click any image → **Remove background** → **Copy without background** or **Download without background**.
- On-device background removal with the ISNet model (Apache-2.0), on the GPU through WebGPU when available, otherwise on the CPU (WebAssembly).
- Edge cleanup (blur-fusion foreground estimation) so hair and soft edges don't keep a halo of the old background. Output is a full-resolution PNG with transparency.
- Picks the largest `srcset` candidate, and works with cross-origin, `data:`, `blob:` and iframe images, and images that check the `Referer`.
- An in-page progress toast with stages, a queue, cancel, and readable errors. On pages where extensions can't run, the toolbar badge shows progress instead.
- A toolbar popup: acceleration status and how to enable WebGPU, **Force CPU**, and **Ask where to save**.
- Firefox: signed builds update automatically from GitHub Releases.

[Unreleased]: https://github.com/auuruum/copy-without-background/compare/v0.1.3...HEAD
[0.1.3]: https://github.com/auuruum/copy-without-background/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/auuruum/copy-without-background/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/auuruum/copy-without-background/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/auuruum/copy-without-background/releases/tag/v0.1.0
