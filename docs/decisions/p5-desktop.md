# Phase 5: Tauri desktop build

Tauri v2 shell in `app/src-tauri/`. It wraps the same Vite build (`app/dist`) in a system webview (WebView2 on Windows, WKWebView on macOS, WebKitGTK 4.1 on Linux).

## STATUS: written, NOT compiled, NOT run

Rust was not installed on the authoring machine. Nothing under `src-tauri/` has been compiled or launched, no installer was produced, and `Cargo.lock` does not exist yet (the first `cargo` run creates it; commit it then). What was actually run: `tauri icon` (icon generation, node only), `tsc`, `vitest` on `test/tauri-config.test.ts` and `test/pwa-config.test.ts`, `npm run build`, and a `vite build` with `TAURI_ENV_PLATFORM` set (checked: no `sw.js`/manifest emitted, CSP meta carries `ipc:`). Config keys were taken from the current Tauri v2 docs (context7), not from memory, but `tauri build` on a real toolchain is the only real proof.

## Build

Prerequisites: Node 22, Rust stable, platform deps (Windows: WebView2 + MSVC build tools; Linux: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev libgtk-3-dev`; macOS: Xcode CLT).

```
npm ci                      # repo root
cd app
npm run tauri:dev           # runs vite on :5173 (strict) and opens the window
npm run tauri:build         # runs `npm run build`, then bundles installers
```

Output: `app/src-tauri/target/release/bundle/` (msi/nsis, dmg/app, deb/rpm/AppImage). CI: `.github/workflows/desktop.yml` (windows-latest, macos-latest universal, ubuntu-22.04), unsigned, uploads artifacts only, no release publishing.

## Privacy

- No plugins at all: `Cargo.toml` depends on `tauri` only; no updater, no http, no shell, no fs, no dialog. `capabilities/default.json` is `core:default` only. No custom commands.
- CSP in `tauri.conf.json` mirrors `app/vite.config.ts` (`wasm-unsafe-eval`, `worker-src 'self' blob:`) plus `connect-src 'self' ipc: http://ipc.localhost`, which Tauri's IPC needs. No external origins. When the Tauri CLI builds (`TAURI_ENV_PLATFORM` set) the HTML meta CSP gets the same `ipc:` additions.
- `app/test/tauri-config.test.ts` statically asserts all of the above (no updater/plugins/pubkey, core-only capability, CSP free of external origins).

## Web-vs-desktop differences

- **Service worker / PWA:** disabled for desktop builds (`VitePWA({ disable })` when `TAURI_ENV_PLATFORM` is set; `UpdatePrompt` also skips when `__TAURI_INTERNALS__` exists). The bundle is embedded in the binary, so offline is inherent. The web build is unchanged.
- **File open/save (known gap, unverified):** `app/src/io/files.ts` uses the File System Access API when present, else `<input type=file>` for open and an `<a download>` blob link for save. On Windows WebView2 (Chromium) the pickers should work as in Chrome. On macOS (WKWebView) and Linux (WebKitGTK) the API is absent: open via `<input>` should work; save via blob download is **likely not to work** in the Tauri webview (no download handler is configured). Fix when verified on those platforms: add `tauri-plugin-dialog` + `tauri-plugin-fs` with `dialog:allow-open`, `dialog:allow-save` and a runtime-only fs scope (the user-chosen path), and a `FileAccess` implementation next to `browserFiles`. Deliberately not added blind, because it adds permissions and uncompiled code.

## libavoid wasm replaceability (LGPL-2.1)

Tauri embeds `frontendDist` into the executable, so `assets/libavoid.wasm` is **not** a loose file next to the installed app (this corrects the earlier note in `p5-wasm-replace.md`). Replacement for the desktop build is therefore by rebuild: `LIBAVOID_WASM=/path/to/libavoid.wasm npm run tauri:build` in `app/`; the build emits it as `assets/libavoid.wasm` and embeds it. Because the app code is open and rebuildable with the user's own wasm, the relink/replace requirement is met by the build, not by an in-place swap. If an in-place swap is wanted later, ship the wasm via `bundle.resources` and serve it with a custom protocol; not done.
Ship with every installer: the LGPL-2.1 text and a pointer to the libavoid (adaptagrams) source and the build scripts. Not yet bundled; owed (no LICENSE file exists in the repo yet). Engineering note, not legal advice.

## Owed

Signing and notarisation (Windows code signing, Apple Developer ID + notarisation; artifacts are unsigned, so SmartScreen/Gatekeeper warnings are expected); first real compile on all three OSes; file save verification on macOS/Linux; icon art is rasterised from the PWA icon (`tauri icon public/icon-512.png`, desktop sizes only); commit `Cargo.lock`.
