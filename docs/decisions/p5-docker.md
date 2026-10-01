# Phase 5: Docker image

A multi-stage image that serves the built editor as static files. No backend, no environment, no outbound network access.

## Use

```
docker compose up -d          # http://localhost:8080
GRAPH_PORT=9000 docker compose up -d
docker compose down
```

or without compose: `docker build -t graph .` then `docker run -d -p 8080:8080 graph`. Build context is the repo root.

## Files

- `Dockerfile`: stage 1 `node:24-alpine` runs workspace `npm ci` (manifests copied first for layer caching) and `npm run build` (tsc + vite build, emits `app/dist`). Stage 2 `nginxinc/nginx-unprivileged:1.28-alpine` (uid 101, port 8080, no root) copies `app/dist/` to `/usr/share/nginx/html/`, plus the libavoid-js LGPL license and a notice into `/licenses/`.
- `docker/nginx.conf`: installed as `conf.d/default.conf`.
- `.dockerignore`, `docker-compose.yml` (read-only root fs, tmpfs `/tmp`, all capabilities dropped, no-new-privileges, healthcheck from the image).
- `.github/workflows/docker.yml`: builds the image and curl smoke-tests it. No registry push.

## nginx behaviour

- MIME: `.wasm` is `application/wasm` and `.webmanifest` is `application/manifest+json` (explicit locations, independent of the stock `mime.types`); JS from stock types.
- Cache-Control (one `map` on the final URI): `index.html`, `/`, `sw.js`, `workbox-*.js`, `manifest.webmanifest` and `assets/libavoid.wasm` are `no-cache`; other `/assets/*` (Vite content-hashed) are `public, max-age=31536000, immutable`; the rest one day. Cache-Control is added without `always`, so errors are never cached as immutable.
- SPA fallback to `index.html` for unknown paths; `/assets/`, `/licenses/`, `sw.js` return a real 404 when missing (a missing chunk must not be served as HTML).
- gzip on for text, JS, JSON, SVG, wasm, manifest.
- Security headers: CSP identical to the build-time `<meta>` CSP in `app/vite.config.ts` plus `frame-ancestors 'none'` (only valid as a header), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, restrictive `Permissions-Policy`, COOP `same-origin`. If you change the CSP in `vite.config.ts`, change it here too. No telemetry, no external origins.
- Serve over HTTPS (reverse proxy) or from `localhost` for the service worker/PWA to register; plain `http://<lan-ip>:8080` runs the editor but without PWA install/offline.

## Replacing libavoid.wasm (LGPL-2.1)

libavoid is shipped as the separate, unhashed file `assets/libavoid.wasm`. Two ways, details in `docs/decisions/p5-wasm-replace.md`:

1. Runtime bind mount: uncomment the `volumes` entry in `docker-compose.yml`, i.e. `./libavoid.wasm:/usr/share/nginx/html/assets/libavoid.wasm:ro`. The file must be world-readable (container user is 101). Fresh browsers get your file immediately (served `no-cache`). Browsers that already installed the PWA keep the old wasm from the service-worker precache (its revision is baked into `sw.js` at build time) until the service worker changes: clear site data / unregister the SW, or use option 2.
2. Build time: put the file in the build context and run `docker build --build-arg LIBAVOID_WASM_FILE=libavoid.wasm .`. The precache revision is computed from your file, so installed PWAs update and show the "New version available" prompt.

The image contains `/licenses/libavoid-js-LICENSE.txt` and `/licenses/LGPL-NOTICE.txt` (upstream source pointers: adaptagrams and libavoid-js). Our build notes for rebuilding the wasm: `docs/decisions/p0-libavoid-spike.md`. Modified builds must be published under LGPL-2.1-or-later with their build scripts. Engineering note, not legal advice.

## Verified / not verified

See the Docker section in `docs/decisions/p5-status.md`.
