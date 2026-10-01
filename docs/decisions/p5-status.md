# Phase 5 status: PWA, packaging

Branch `feature/p5-packaging`. Plan: `diagram-app-plan.md` Phase 5.

## PWA (done, browser-verified 2026-10-01)

- **Plugin:** `vite-plugin-pwa@1.3.0` (peer range includes Vite 8) with `workbox-build` and `workbox-window` 7.4 as dev dependencies. `registerType: 'prompt'`, `injectRegister: false`. Config lives in `app/pwa.config.ts`, wired in `app/vite.config.ts`. The build-only CSP meta is unchanged and still valid: the worker, manifest and wasm are same-origin, `connect-src 'self'`.
- **Manifest and icons:** `manifest.webmanifest` generated from the config (standalone, 192, 512, maskable 512, SVG). PNGs are rasterised from `public/favicon.svg` / `public/icon-maskable.svg` by `app/scripts/gen-icons.mjs` (our own art, no vendor art).
- **Precache:** full build output, 126 unique URLs, about 8.7 MiB: app chunks, lazy chunks (mermaid, elk, diagrams), the router worker, css, icons, wasm. `maximumFileSizeToCacheInBytes` 20 MiB (elk chunk is 1.4 MB). No runtime caching rules, no cross-origin requests. `clientsClaim: true` so the first session is already offline-capable; `skipWaiting` stays off so an updated worker waits for the user.
- **Update prompt:** `app/src/ui/UpdatePrompt.tsx` (bottom-right toast, "New version available", Reload / Later). It dynamic-imports `virtual:pwa-register` only when `import.meta.env.PROD`, so it is inert in dev and in vitest.
- **Stable wasm:** the libavoid wasm is emitted as `assets/libavoid.wasm` (no hash) by `stableWasmPlugin` (needed in both the main and the `worker.plugins` builds, because the router worker is bundled separately). libavoid-js's glue also contains a dead `new URL("libavoid.wasm", import.meta.url)` fallback that Vite would emit as a second hashed copy; the plugin rewrites it. The precache entry carries a content revision (`dontCacheBustURLsMatching` excludes the wasm). `LIBAVOID_WASM=<path>` at build time swaps the source file. See `docs/decisions/p5-wasm-replace.md`.
- **Test:** `app/test/pwa-config.test.ts` (5 tests, config-level, no full build).

## Evidence (installed Chrome, playwright-core, `vite preview` on 4173, production build)

- SW registered and activated, scope `/`, controlling the page on first load. Precache contains `/assets/libavoid.wasm`, the router worker, 3 mermaid chunks, the manifest.
- `context.setOffline(true)` + reload: editor renders, SW controls the page. In that state a Mermaid text import (lazy chunk) works, and with Edge style "Avoid obstacles" the router worker loaded `/assets/libavoid.wasm` with status 200 `fromServiceWorker=true` and produced routed edge paths. No failed requests, no requests to another origin, no console errors.
- Update flow: with the old SW installed, `sw.js` was changed on disk, page revisited: toast "New version available" appeared; clicking Reload activated the new worker and reloaded the page, toast gone.
- `LIBAVOID_WASM` override: build with a 1-byte-larger wasm emitted it at `dist/assets/libavoid.wasm` (492030 bytes) and changed the precache revision.
- `tsc -p .` clean; `vitest run test/pwa-config.test.ts` 5 of 5.

## Not checked

- Edge (same engine; only Chrome tested), install prompt / installed standalone window, Lighthouse PWA audit, Safari/Firefox (not required).
- Full app test suite (left to the lead).
- Overwriting `assets/libavoid.wasm` inside an already-installed PWA: documented as needing a rebuild or cleared site data, not exercised.
- Replacing with a really rebuilt LGPL wasm (only a byte-padded copy was used to prove the plumbing).
- The unused workbox copy `dist/workbox-*.js` is precache-excluded by design (SW imports it).

## Remaining Phase 5

Tauri desktop build, Docker image (static server; must serve `.wasm` as `application/wasm` and `manifest.webmanifest` correctly).

## Desktop (Tauri v2) - written, NOT compiled (2026-10-01)

`app/src-tauri/` (Cargo.toml, build.rs, lib.rs/main.rs, tauri.conf.json, core-only capability, icons from `tauri icon`), scripts `tauri:dev` / `tauri:build`, `.github/workflows/desktop.yml` (win, macOS universal, ubuntu-22.04; unsigned; artifacts only), `app/test/tauri-config.test.ts` (static no-telemetry checks). No plugins, no network capability. PWA plugin and SW registration are skipped under the Tauri CLI. Rust was not available: nothing was compiled or launched; no Cargo.lock. Open: file save on macOS/Linux webviews, signing, wasm swap is rebuild-only (embedded assets). Details: `docs/decisions/p5-desktop.md`.

## Docker (written 2026-10-01, NOT run in Docker)

Files: `Dockerfile`, `docker/nginx.conf`, `docker/LGPL-NOTICE.txt`, `.dockerignore`, `docker-compose.yml`, `.github/workflows/docker.yml`; doc `docs/decisions/p5-docker.md`.

Verified locally: the build stage commands (`npm ci` + `npm run build` from the repo root, in a copy containing only what the `.dockerignore` lets through) succeed and emit `app/dist` with `index.html`, `sw.js`, `manifest.webmanifest`, `assets/libavoid.wasm`, `libavoid-js/LICENSE` exists for the COPY. Gotcha found: `NODE_ENV=production` in the shell skips devDependencies and breaks the build; the Dockerfile does not set it.

NOT run: `docker build`, `docker compose up`, nginx (not installed, `nginx -t` never executed, config reviewed by hand), the GitHub Actions workflow, the `nginxinc/nginx-unprivileged:1.28-alpine` tag existence, read-only root fs with that image, `LIBAVOID_WASM_FILE` build arg, the bind-mount replacement, browser/PWA behaviour behind nginx. First CI run of `docker.yml` is the real test.
