# Diagram App — Build Plan

A free, offline-first architecture & network diagramming tool that combines auto-routed
connectors (Drawbridge-style) with animated data flow (GravelGraph-style).

## Tech Stack Summary

| Layer | Choice | Notes |
|---|---|---|
| Diagram engine | maxGraph (TypeScript, SVG) | mxGraph successor, native draw.io XML compatibility. Currently alpha — validate early. |
| Routing | libavoid, compiled to WASM | Proven orthogonal routing engine. LGPL-2.1 — confirm linking/distribution model. |
| Animation | Custom layer on routed paths | `requestAnimationFrame` or SVG `offset-path`/`motion-path` along libavoid's polyline output. |
| UI shell | React + TypeScript, Vite, Zustand, Tailwind | |
| Desktop | Tauri (Rust) | Smaller footprint than Electron, fits no-telemetry positioning. |
| Self-hosted | Docker (static file server + optional relay) | `docker compose up -d` |
| Collaboration | Yjs (CRDT) over encrypted WebSocket | Relay never sees plaintext content. |
| Offline | Service worker + File System Access API + IndexedDB | Icon packs lazy-loaded per provider. |
| File format | `.drawio` XML (canonical) | Import/export Mermaid, Terraform, `.vsdx`, CDP/LLDP neighbor output. |
| AI integration | MCP server (Node/TS) | Read + write access to the live diagram model. |

## Phase 0 — Foundation & Spikes (2–3 weeks)
- Validate libavoid → WASM routing performance
- Validate maxGraph's draw.io XML round-trip fidelity (alpha risk)
- Lock canonical file format and the animation data model (per-edge: speed, color, direction)

**Exit criteria:**
- libavoid-WASM routes a 200-node/300-edge graph in under 100ms per re-route
- maxGraph round-trips a real draw.io file (open in draw.io, re-export, diff) with no data loss
- File format schema + animation data model written down and frozen
- Go/no-go decision made on maxGraph vs. mxGraph fork

## Phase 1 — MVP: The Editor (6–8 weeks)
- Canvas: maxGraph + libavoid routing, drag/drop, manual waypoint override
- Icon library: one cloud provider pack (AWS) + basic network devices, lazy-loaded
- Import/export: draw.io native, PNG/SVG/PDF export
- Local save only (File System Access API) — no accounts, no backend
- Ship as a working single-player tool before adding anything else

**Exit criteria:**
- User can create, save, reload, and edit a diagram entirely offline, zero data loss
- Diagram round-trips through draw.io (native app) unchanged
- PNG/SVG/PDF export visually matches on-screen render
- Dogfood test: build one real architecture diagram end-to-end with no editor blockers

## Phase 2 — Animation (3–4 weeks)
- Flow definitions attached to edges, playback via `requestAnimationFrame`/`motion-path`
- Multiple concurrent flows, per-flow color/speed
- Play / pause / scrub controls
- GIF/video export (offscreen canvas frame capture — budget extra time)

**Exit criteria:**
- 10+ concurrent animated flows hold 60fps on target hardware
- Play/pause/scrub state stays correct across edits (add/remove edge mid-playback)
- GIF/video export matches live playback, exports in under 30s for a 10s clip

## Phase 3 — Interop & Platforms (4–6 weeks)
- Mermaid and Terraform import
- Visio `.vsdx` import/export
- `show cdp neighbors` / `show lldp neighbors` paste-to-topology
- Desktop app (Tauri) and Docker self-host image

**Exit criteria:**
- Each import format (Mermaid, Terraform, `.vsdx`, CDP/LLDP) tested against 3+ real-world samples, produces usable topology
- Tauri build runs on Windows/Mac/Linux, offline, no telemetry calls
- `docker compose up -d` serves working editor with no manual config

## Phase 4 — Collaboration (4–6 weeks)
- Yjs CRDT + encrypted WebSocket relay
- Comment / review mode

**Exit criteria:**
- 2+ clients edit same diagram concurrently, no lost/conflicting updates
- Relay operator (server admin) cannot read diagram content — verified via network capture
- Reconnect after network drop resyncs cleanly, no duplicate/corrupt state

## Phase 5 — Differentiators (ongoing, pick 1–2 to start)
- MCP server: read + write access to live diagrams from an AI assistant
- Live infra drift detection (read-only cloud API connector — treat as its own mini-project)
- Cost overlay per component / flow

**Exit criteria (per differentiator shipped):**
- MCP server: AI assistant can read live diagram state and make a write that appears in the editor in real time
- Drift detection: flags at least one real mismatch between live cloud state and diagram in a test account
- Cost overlay: per-component estimate within a defined error margin of actual provider billing

## Standing Risks
- **maxGraph alpha status** could slow Phase 0–1; have a fallback plan (fork mxGraph directly)
- **libavoid is LGPL-2.1** — confirm linking/distribution obligations before launch, not after
- **Icon licensing** — use official AWS/GCP/Azure/Cloudflare icon kits under their brand
  guidelines; don't assume free reuse of trademarked icon sets
