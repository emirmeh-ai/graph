# P2 share and embed: status

Branch `feature/p2-share-embed` (plan: `docs/plans/2026-10-16-gravelgraph-parity-gaps.md`, phase P2).

## What changed

- **Item 5, Copy share link**: already shipped before P2 (`Toolbar.tsx`, `EditorController.copyShareLink`, `io/share.ts`). Nothing built.
- **Item 4, Copy embed code** (File menu, `ui/EmbedDialog.tsx`, `io/embed.ts`). Two kinds: the `<graph-viewer>` web component with the whole diagram in a `data` attribute (diagram up to 1 MiB, the viewer's own inline cap), and an `<iframe>` pointing at `viewer.html?src=` with a placeholder `https://YOUR-SERVER/diagram.drawio` for a file the user hosts. Attributes are single-quoted (`&` and `'` escaped), which keeps a `.drawio` file about 5x shorter than `&quot;` escaping. Disabled in the desktop shell, like the share link.
- **Item 6, Portable HTML** (Export > Web page, `EditorController.exportPortableHtml`, `io/embed.ts#buildPortableHtml`). One file: the viewer IIFE inlined (`</script` and `<!--` escaped) plus the diagram in a `data` attribute. Cap 1 MiB diagram, 3 MiB file.
- **Viewer ships with the editor** (decision 2026-10-16: option "ship in app/dist/viewer"). `npm run build` in `app/` now also runs `build:viewer` and `scripts/copy-viewer.mjs`, so one deploy serves the editor and `/viewer/` (graph-viewer.js, viewer.html, router worker, wasm). The editor's service worker ignores `viewer/**` (no precache, navigation fallback denied) so the viewer's own worker keeps its folder. `docker/nginx.conf`'s `/viewer/` block now has files to serve (the Dockerfile copies `app/dist/`).
- `io/viewerScript.ts` is the only editor code that calls `fetch`: one same-origin GET of `viewer/graph-viewer.js`, refused for any other origin. `offline.test.ts` exempts exactly that file; the response is checked by `checkViewerScript` (a single-page host answers a missing file with HTML and status 200).

## Routing in the portable page (decision: "bake routes")

The inlined viewer has no routing worker. Routes need no baking step: `applyRoutes` already writes libavoid's result into each edge's stored waypoints, and `saveDocument` writes them. So a diagram that has been on screen exports with its routes. Not covered: an export started within the moment before a pending reroute lands (the routes are written asynchronously).

## Verified

- `npx tsc -p .` clean; new tests `embed.test.ts` (snippet escaping and parse-back, hostile base, size caps, script checks, inlining of `</script>` and `<!--`, controller export, `loadViewerScript`) and `embed-dialog.test.ts`.
- Real Chrome (headless, system Chrome, `vite preview` of a fresh `npm run build`, Playwright script): template diagram, File > Copy embed code shows the snippet; Export > Web page downloaded `Untitled.html` (594 KB); the snippet pasted into a static page on the same origin loaded the viewer and drew the diagram (shadow root SVG, no error text); the downloaded file opened from `file://` in an offline context made no network request, drew the diagram and the flow dots moved between two samples; no console errors.

## Not checked

- Cloudflare deploy of `/viewer/` (the build output is verified locally, the deployed path is not); an embed from a page on another origin (cross-origin: routing worker unavailable, stored routes still show; `X-Frame-Options`/`frame-ancestors` for the iframe on Cloudflare is not set, so any site can frame `viewer.html`).
- Firefox and Safari; Tauri build (it runs `npm run build`, so it now also builds the viewer; not run).
- Portable page of a large diagram close to the 1 MiB cap; dark theme (the page and the snippet use the viewer's default light theme).
- The editor's Export menu needs two clicks to open on first use after loading a template in the headless run (a first click was swallowed); not investigated, not from this change.

## Review round (2026-10-16)

Reviewed by `ecc:typescript-reviewer` and `ecc:security-reviewer`. No exploitable issue found. Fixed: Shift+Tab escaping the embed dialog with the iframe radio selected; "Exported web page." announced after a failed export; `<!--` now escaped as `<!--` (valid in `u`-flag regex literals).

Added after the review: `app/public/_headers` (Cloudflare): editor gets `X-Frame-Options: DENY` and `frame-ancestors 'none'`; `/viewer/*` detaches both so it can be framed; `graph-viewer.js` gets `Access-Control-Allow-Origin: *`. **Not verified on a real Cloudflare deploy** (vite preview ignores `_headers`); check the live response headers after deploy. The portable page now has a meta CSP: `default-src 'none'`, the one inline script pinned by sha256, `connect-src 'none'`, inline styles allowed. Checked in Chrome offline: still renders, animates, no console errors.

Left alone: the service-worker denylist `/^\/viewer\//` assumes the editor is served at the site root (the default).
