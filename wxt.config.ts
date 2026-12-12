import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

const ORT_DIST = 'node_modules/onnxruntime-web/dist';
// Only the files the inference worker loads: the JSEP bundle (WebGPU + WASM) and its binary.
const ORT_FILES = ['ort.bundle.min.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];
const REPO = 'https://github.com/auuruum/copy-without-background';

export default defineConfig({
  srcDir: 'src',
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    permissions: [
      browser === 'firefox' ? 'menus' : 'contextMenus',
      'storage',
      'activeTab',
      'scripting',
      'downloads',
      'clipboardWrite',
      ...(browser === 'firefox' ? [] : ['offscreen']),
    ],
    // Fetching images from any site or CDN without CORS restrictions.
    host_permissions: ['<all_urls>'],
    // onnxruntime-web compiles its WebAssembly at run time.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'copy-without-background@auuruum.github.io',
              strict_min_version: '140.0',
              data_collection_permissions: { required: ['none'] },
              // Self-distributed .xpi: Firefox checks the latest GitHub Release for updates.
              // AMO rejects this key on listed versions; drop it when publishing there.
              update_url: `${REPO}/releases/latest/download/updates.json`,
            },
            // data_collection_permissions needs Firefox for Android 142+; silences web-ext lint.
            gecko_android: { strict_min_version: '142.0' },
          },
        }
      : {
          // Cross-origin isolation gives the offscreen document SharedArrayBuffer → multi-threaded WASM.
          cross_origin_embedder_policy: { value: 'require-corp' },
          cross_origin_opener_policy: { value: 'same-origin' },
        }),
  }),
  zip: {
    // The sources zip is for AMO review. The model is a download (`pnpm fetch-models`), not source.
    excludeSources: [
      'public/models/**',
      'docs/screenshots/**',
      'artifacts/**',
      'web-ext-artifacts/**',
      'test-results/**',
      'playwright-report/**',
      'blob-report/**',
      'coverage/**',
    ],
  },
  hooks: {
    'build:publicAssets': (_wxt, assets) => {
      for (const file of ORT_FILES)
        assets.push({ absoluteSrc: resolve(ORT_DIST, file), relativeDest: `ort/${file}` });
    },
  },
});
