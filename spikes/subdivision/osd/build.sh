#!/bin/sh
# CS-577: builds OpenSubdiv's Far (with Sdc and Vtr) and bindings.cpp to
# WebAssembly, outside the repository. Nothing it makes is committed.
#
#   OPENSUBDIV_SRC   OpenSubdiv's source tree, a release tag's checkout
#                    (default ~/.cache/cesium-spikes/opensubdiv/src-3.8.0)
#   OPENSUBDIV_OUT   where the builds go (default ~/.cache/cesium-spikes/opensubdiv/wasm)
#   EMSDK            an installed Emscripten SDK (its emsdk_env.sh is sourced)
#
# Two builds: o3/ (speed, the one the Lab page measures) and oz/ (size).
# Each holds opensubdiv.mjs and opensubdiv.wasm. Serve one to the Lab page
# with OPENSUBDIV_WASM_DIR=<build> (vite.config.ts serves it at /opensubdiv-wasm/).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
src=${OPENSUBDIV_SRC:-$HOME/.cache/cesium-spikes/opensubdiv/src-3.8.0}
out=${OPENSUBDIV_OUT:-$HOME/.cache/cesium-spikes/opensubdiv/wasm}
. "${EMSDK:?set EMSDK to an installed Emscripten SDK}/emsdk_env.sh" >/dev/null 2>&1

sources=$(ls "$src"/opensubdiv/sdc/*.cpp "$src"/opensubdiv/vtr/*.cpp "$src"/opensubdiv/far/*.cpp)

for variant in o3 oz; do
  case $variant in
    o3) opt=-O3 ;;
    oz) opt=-Oz ;;
  esac
  dir="$out/$variant"
  mkdir -p "$dir/obj"
  objects=""
  for file in $sources; do
    name=$(echo "$file" | sed "s|$src/opensubdiv/||; s|/|_|g; s|\.cpp$|.o|")
    object="$dir/obj/$name"
    if [ ! -f "$object" ] || [ "$file" -nt "$object" ]; then
      em++ $opt -std=c++17 -fno-exceptions -fno-rtti -DNDEBUG -I"$src" -c "$file" -o "$object"
    fi
    objects="$objects $object"
  done
  em++ $opt -std=c++17 -fno-exceptions -fno-rtti -DNDEBUG -I"$src" \
    "$here/bindings.cpp" $objects \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createOpenSubdiv \
    -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=0 \
    -sEXPORTED_FUNCTIONS=_malloc,_free \
    -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP32,HEAPF64 \
    -o "$dir/opensubdiv.mjs"
  echo "$dir: $(wc -c <"$dir/opensubdiv.wasm") bytes of WebAssembly, $(wc -c <"$dir/opensubdiv.mjs") of JavaScript"
done
