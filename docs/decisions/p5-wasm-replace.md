# Replacing the libavoid wasm (LGPL-2.1)

`libavoid` (adaptagrams, LGPL-2.1-or-later) is shipped as a separate, unmodified-by-us `.wasm` file via the npm package `libavoid-js` (LGPL-2.1-or-later, `0.5.0-beta.5`). Our code does not link it statically: the app loads it at run time from a stable file name, so a user can swap in their own build of the library. This is the replaceability required by the plan's Phase 5 exit criterion.

## Where the file is

In every web distribution (dev build output, PWA, Docker image, Tauri bundle) the wasm is at a fixed, unhashed path relative to the app root:

```
assets/libavoid.wasm
```

It is not hashed, renamed or inlined (`app/pwa.config.ts`, `stableWasmPlugin`; `WASM_DIST_PATH`). The router web worker (`assets/router.worker-<hash>.js`) fetches it as a sibling file. Nothing else references it. Contract test: `app/test/pwa-config.test.ts`.

## How to replace it

1. Build your own `libavoid.wasm` from the adaptagrams sources with the same embind interface that `libavoid-js` 0.5.0-beta.5 exports (the JS glue in `node_modules/libavoid-js/dist/index.js` expects that interface). Build notes and flags used in our spike (Emscripten 6.0.10, `-O3 -fwasm-exceptions`; the flag is required because libavoid throws C++ exceptions) are in `docs/decisions/p0-libavoid-spike.md` and `spikes/native/build.ps1`. The spike builds bare libavoid without the embind layer; the layer comes from the `libavoid-js` sources (`https://github.com/Aksem/libavoid-js` family), which you also need to rebuild.
2. Either
   - at build time: `LIBAVOID_WASM=/path/to/libavoid.wasm npm run build` in `app/` (the build then emits your file as `dist/assets/libavoid.wasm` and the PWA precache revision is computed from it), or
   - in an already built distribution: overwrite `assets/libavoid.wasm` in the served directory (Docker: the `assets/` folder of the web root; Tauri: not possible, assets are embedded in the executable; rebuild with `LIBAVOID_WASM`, see `p5-desktop.md`).
3. Reload with a cleared cache. For the PWA see below.

## PWA caching and replacement

The service worker (Workbox) precaches `assets/libavoid.wasm` with a content revision (an MD5 of the file taken at build time), not by file name; hashed files under `assets/` are precached without one. Consequences:

- A rebuild with `LIBAVOID_WASM=...` changes the revision, so installed PWAs get a new service worker and show the "New version available" prompt.
- Overwriting the file inside an already built `dist/` does not change `sw.js`, so browsers that installed the app keep serving the old wasm from the precache until the service worker changes. In that case either rebuild (preferred) or clear the site data / unregister the service worker (DevTools, Application tab). Fresh visitors get your file.

## LGPL notes

- The unmodified libavoid source is the upstream adaptagrams project; modifications, if any, must be published under LGPL-2.1-or-later together with the build scripts. Our app code is not a derivative work because it only calls the library through the replaceable wasm boundary.
- Ship the LGPL text and a pointer to the corresponding source with every distribution (Phase 5 packaging tasks: Docker image, Tauri bundle).
- This is an engineering note, not legal advice.
