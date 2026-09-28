# P0 spike: libavoid routing performance

Date: 2026-09-28. Node v24.21.0, Windows 11, single thread. Gate from the plan: 200 nodes / 300 edges, re-route under 100 ms.

Two graphs, same 200 nodes on a 20-column grid, 300 edges each:
- **local**: edges join grid neighbours. Typical of a tidy diagram. `spikes/fixtures/perf-local.txt`
- **random**: edges join random node pairs anywhere on the grid (dense mesh, worst case). `spikes/fixtures/perf-random.txt`

"Move" = shift one shape by a few pixels and run `processTransaction()`, 60 times, median (p95).

## Result 1: the npm build is not the problem

`libavoid-js@0.5.0-beta.5` (npm) via `spikes/scripts/bench-libavoid.mjs`, versus libavoid built from source (adaptagrams v1.0.4, Emscripten 6.0.10, `-O3 -fwasm-exceptions`) via `spikes/native/bench.cpp`, no JS bindings. Local graph, full quality:

| Build | Initial route | Move (median) |
|---|---|---|
| npm libavoid-js | 185 ms | 196-279 ms |
| ours, asserts on (as upstream ships: no `-DNDEBUG`, 301 `COLA_ASSERT` sites live) | 153 ms | 176-262 ms |
| ours, `-DNDEBUG` | 153 ms | 175-251 ms |

Same route output (1168 points). Asserts and bindings add nothing measurable. The cost is libavoid's algorithm running in wasm. The earlier guess that the npm wasm was a slow debug build is **refuted**.

Note: the upstream repo (0.4.5, WebIDL) and the npm package (0.5.0-beta.5, embind) are different code lines; I built from the adaptagrams sources and did not reproduce either package's binding layer.

## Result 2: which settings cost the time

Our `-DNDEBUG` build. `nocross` = crossing penalty 0. `nonudge` = all nudging options and the unifying pre-processing step off.

| Graph | Settings | Initial | Move (median) |
|---|---|---|---|
| local | full quality (crossing 50, nudging on) | 153 ms | 175-251 ms |
| local | nonudge | 202 ms | 153-219 ms |
| local | nocross | 129 ms | ~100 ms |
| local | **nonudge + nocross** | 107 ms | **79-83 ms (p95 89-100)** |
| random | full quality | over 100 s (killed) | not reached |
| random | nocross only | over 100 s (killed) | not reached |
| random | nonudge only | over 100 s (killed) | not reached |
| random | nonudge + nocross | 346 ms | ~490-500 ms |

Findings:
- On a tidy graph, only the cheapest settings meet the 100 ms gate, and only just (p95 up to 100 ms).
- On a dense mesh of long links, either expensive feature alone makes routing effectively unbounded. Both off gives about 0.5 s per move, so the gate is missed there too.
- Crossing avoidance and nudging are the quality features (fewer crossings, parallel segments separated). Turning them off gives the plainer routes that the product is meant to beat.

## Consequence for the plan

The gate as written ("200/300 under 100 ms, full quality") is **not achievable** with libavoid as configured. A revised approach that the data supports, not yet built or tested:
1. **Two quality tiers.** Cheap settings while dragging (about 80 ms on tidy graphs), full quality when the drag ends. The router settings can be changed between transactions.
2. **Run the router in a Web Worker** with a time budget and cancellation, so a dense diagram never freezes the UI. Keep the last good route on screen until the new one arrives.
3. **Route only a local neighbourhood while dragging** (the moved shape plus nearby obstacles and connectors). Not measured; small graphs route in a few milliseconds (a 40-node local graph moved in ~6 ms with the npm build).
4. **Rewrite the gate:** "tidy 200/300: drag re-route under 100 ms in cheap mode; full-quality settle under 500 ms off the main thread; dense meshes degrade to cheap mode automatically."

Not tested: browser wasm speed (Node only), a realistic topology between "tidy grid" and "random mesh" (for example spine-leaf, hub-and-spoke), the neighbourhood approach, and whether another orthogonal router (elkjs, draw.io/maxGraph built-in edge styles) beats these numbers.

## Build recipe

`spikes/native/build.ps1`. Needs Emscripten (installed at `C:\Temp\tools\emsdk`, outside the repo, about 0.7 GB download) and the adaptagrams sources plus a small header patch. `-fwasm-exceptions` is required: libavoid throws C++ exceptions, and without the flag the program aborts inside `__Unwind_RaiseException`.
