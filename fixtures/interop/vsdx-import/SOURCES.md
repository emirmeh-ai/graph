# VSDX import samples: origin and licence

All four files are **Visio-authored**: each `docProps/app.xml` names `<Application>Microsoft Visio</Application>`
and each package carries Visio's own masters, stylesheets and window state. None was written by draw.io, LibreOffice
or Graph, so they count as real samples (the export goldens in `fixtures/interop/vsdx/` do not).

Origin: Apache POI test data, `test-data/diagram/` in <https://github.com/apache/poi> (branch `trunk`, fetched
2026-09-30 from `raw.githubusercontent.com`). Licence: Apache License 2.0 (the repository's `legal/LICENSE`), which
covers the project's test data; these files came in as bug attachments and test cases. The licence was read from
the repository, not confirmed per file with each author. If a file is ever questioned, delete it and the test that
names it; nothing else depends on it.

| File | Author (document properties) | What it holds | Notes |
|---|---|---|---|
| `60489.vsdx` | Kevin Nguyen | one page, 108 shapes, 15 connectors (11 glued at both ends, 4 branch off another connector), layers, 4 masters, flowchart shapes and stick figures | connector-to-connector glue becomes junction dots |
| `60973.vsdx` | none set | four pages (Structural, Physical, Logical, Rack), 33 masters, network stencils, EMF pictures | 16 EMF pictures are not imported (warning); several free connectors |
| `test.vsdx` | Pascal Essiembre | one page, 2 masters (a "Classic" grouped shape), from the Basic Diagram template | no connectors |
| `test_text_extraction.vsdx` | none set | one page, 3 masters, text in several shapes | no connectors |

Left out on purpose:

- `github260.vsdx` (same directory upstream): its shapes are named `com.lucidchart.*`, so it was written by Lucidchart's
  exporter, not Visio; it is not a Visio-authored sample and is not kept.
- The `clusterfuzz-testcase-*.vsdx` files: fuzzer-mutated, not authored by anyone. The hostile-input tests build their
  own malformed packages instead (`packages/vsdx/test/importHostile.test.ts`).
- `.vsd` (binary Visio 2003 and older) files: not zip packages, out of scope.
