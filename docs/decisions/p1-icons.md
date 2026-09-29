# P1: starter icon set

- The icons in `app/src/icons/library.ts` are **original artwork** drawn for this project (simple strokes and boxes, 48x48 viewBox). Nothing is traced or copied from any vendor kit.
- **AWS, GCP and Azure icon kits are deliberately excluded.** Their terms are unverified and not approved (Phase 0 licence audit item). The cloud-architecture glyphs (compute, function, container, object storage, queue, CDN, DNS, user) are vendor-neutral. The plan's "plus AWS" is postponed. The terms review (`p1-aws-icons.md`, 2026-09-29) found no licence to redistribute the icons inside the app, so AWS artwork stays out unless AWS gives written permission.
- Icons are inserted as draw.io `shape=image` vertices with `image=data:image/svg+xml,<base64>` (no `;base64`, since `;` separates style keys), so they open in draw.io unchanged. Device icons prefill the `role` attribute.
- The artwork sits in its own module, loaded with `import()` when the palette first opens (separate chunk, about 5.5 kB). `engine.addIcon` takes the icon object rather than an id so the engine never imports the artwork statically.
- SVG export embeds the image (maxGraph rewrites the URI to `;base64`, which is fine inside SVG). PDF export goes through svg2pdf.js; embedded SVG images inside it are not verifiable headless (no canvas in jsdom) and need a browser check.
- Palette is click-to-add at the view centre; drag onto the canvas is not implemented.
