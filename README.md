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

<!-- TODO(M2): model fetching (`pnpm fetch-models`) -->

## Architecture

<!-- TODO(M9): diagram -->

## Permissions

<!-- TODO(M9): every permission with its justification -->

## Performance

<!-- TODO(M9): measured GPU vs CPU numbers -->

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
