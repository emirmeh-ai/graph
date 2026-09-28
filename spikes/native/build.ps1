# Builds native/bench.cpp with libavoid (adaptagrams v1.0.4, Aksem fork) to wasm using Emscripten.
# Prerequisites (outside the repo, under C:\Temp\tools):
#   git clone --depth 1 https://github.com/emscripten-core/emsdk.git ; .\emsdk.bat install latest ; .\emsdk.bat activate latest
#   git clone --depth 1 --branch v1.0.4 https://github.com/Aksem/adaptagrams.git
#   Patch cola/libavoid/hyperedgeimprover.h: after "namespace Avoid {" add "class Router; struct HyperedgeNewAndDeletedObjectLists;"
# Tested with Emscripten 6.0.10. Run with: node C:\Temp\tools\build\bench-ndebug.js <graph.txt> [ids] [--nonudge] [--nocross]
. C:\Temp\tools\emsdk\emsdk_env.ps1 *> $null
$ag = 'C:\Temp\tools\adaptagrams\cola'
$src = (Get-ChildItem "$ag\libavoid\*.cpp" | ForEach-Object FullName) + (Join-Path $PSScriptRoot 'bench.cpp')
New-Item -ItemType Directory -Force C:\Temp\tools\build | Out-Null
$common = @('-O3', '-fwasm-exceptions', '-I', $ag, '-sENVIRONMENT=node', '-sNODERAWFS=1', '-sALLOW_MEMORY_GROWTH=1', '-sEXIT_RUNTIME=1')
# -fwasm-exceptions is required: libavoid throws, and without it the program aborts in __Unwind_RaiseException.
em++ @common '-DNDEBUG' @src -o C:\Temp\tools\build\bench-ndebug.js   # asserts off
em++ @common @src -o C:\Temp\tools\build\bench-asserts.js             # asserts on (what upstream ships)
