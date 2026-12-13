#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
rev=038f23d3b46a4a4fe94339c87a4d79ca38014130
mkdir -p .deps
archive=.deps/tflm.tar.gz
if [ ! -f "$archive" ]; then
  curl -fsSL --retry 2 "https://codeload.github.com/nxp-mcuxpresso/mcuxsdk-middleware-tensorflow/tar.gz/$rev" -o "$archive"
fi
printf '%s  %s\n' 0971d87c4cf2d033636da18025bfd6192408f5dfc827abc044f1bdf2a4703da3 "$archive" | shasum -a 256 -c -
if [ ! -d ".deps/mcuxsdk-middleware-tensorflow-$rev" ]; then
  tar -xzf "$archive" -C .deps
fi
