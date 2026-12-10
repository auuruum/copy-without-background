# Copy Without Background

Right-click any image on a web page to **copy** or **download** it with the background removed. Everything runs on your device: images are never uploaded, and there's no account, watermark or telemetry.

> Status: early development (pre-0.1.0).

<!-- TODO(M9): screenshot / GIF -->

## Install

<!-- TODO(M9): signed Firefox .xpi, temporary install, Helium "Load unpacked" -->

## Development

Requires Node ≥ 22 and pnpm.

```sh
pnpm install
pnpm dev            # Chromium
pnpm dev:firefox    # Firefox
pnpm build && pnpm build:firefox
pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e
```

## Build from source

The ISNet model (~90 MB) is not stored in git. `pnpm install`, `pnpm build` and `pnpm dev` run `pnpm fetch-models` first. It downloads the `models-v1` release asset, verifies its SHA-256, caches it in `.cache/models/` and copies it to `public/models/`. If the cached file already matches the hash, nothing is downloaded.

To rebuild the model yourself: `uv run scripts/models/convert-isnet.py`. It downloads rembg's fp32 ISNet, converts it to fp16 and prints the SHA-256.

Golden test: `pnpm test:golden`. It also fetches the fp32 model. It compares the TypeScript pipeline against rembg reference masks (`uv run scripts/models/golden-reference.py`).

## Architecture

<!-- TODO(M9): diagram -->

## Permissions

<!-- TODO(M9): every permission with its justification -->

## Performance

<!-- TODO(M9): measured GPU vs CPU numbers -->

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
