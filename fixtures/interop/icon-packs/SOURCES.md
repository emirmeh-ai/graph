# Icon pack fixtures

All artwork here is original placeholder geometry (a rectangle, circle, triangle or diamond) written for this project. No vendor artwork is committed, and the service names ("Example-Compute", "Sample Storage", ...) are invented.

The folder layouts imitate what `docs/decisions/p4-icons.md` recorded from real kits (GCP and Azure verified 2026-09-30, AWS from memory), including the junk real kits carry (`__MACOSX`, `.DS_Store`, PDFs, PNG folders).

- `aws-like/`, `gcp-like/`, `azure-like/`: one tree per adapter.
- `aws-odd/`: a layout the AWS adapter does not recognise; must import through the generic fallback.
- `cloudflare-like/`: flat SVG files, imported by the generic/cloudflare adapter.
- `hostile/`: SVGs with script, handlers, foreignObject, external references, entity bombs and animation tricks. They must never reach the palette in a dangerous form.

Tests zip these trees in memory with fflate; no binary files are committed.
