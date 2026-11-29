#!/bin/zsh
# Builds CS-900's OpenUSD harness outside the repository, against the
# OpenUSD wasm build in the setup store (spikes/usd-readers/README.md says
# how that build was made). Output, in <store>/openusd-26.11.1/harness/:
# openusd_reader.{js,wasm} for the browser (CS-900) and
# openusd_oracle.{js,wasm} for Node (CS-914's test oracle). Nothing here
# ships.
#
#   spikes/usd-readers/openusd/build.sh                  # both
#   spikes/usd-readers/openusd/build.sh openusd_oracle   # one
set -e
here=${0:A:h}
store=${USD_READERS_STORE:-$HOME/.cesium-bench/usd-readers}
usd=$store/openusd-26.11.1
source ${EMSDK_DIR:-$HOME/.cesium-bench/emsdk/7.0.0}/emsdk_env.sh >/dev/null 2>&1
emcmake cmake -S $here -B $usd/harness-build -G "Unix Makefiles" \
  -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DCMAKE_PREFIX_PATH=$usd/inst -DCMAKE_FIND_ROOT_PATH=$usd/inst \
  -Dpxr_DIR=$usd/inst
targets=("$@")
(( $#targets )) || targets=(openusd_reader openusd_oracle)
cmake --build $usd/harness-build --parallel 4 --target $targets
mkdir -p $usd/harness
for name in $targets; do
  cp $usd/harness-build/$name.js $usd/harness-build/$name.wasm $usd/harness/
done
ls -l $usd/harness
