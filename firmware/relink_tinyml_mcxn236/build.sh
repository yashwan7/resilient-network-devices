#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.mcuxpressotools/arm-gnu-toolchain-14.2.rel1-darwin-arm64-arm-none-eabi/bin:$PATH"
python3 -c 'from tools.verify_model import verify_bytes; verify_bytes()'
cmake -S . -B build -G Ninja -DCMAKE_C_COMPILER="$(command -v arm-none-eabi-gcc)" \
 -DCMAKE_CXX_COMPILER="$(command -v arm-none-eabi-g++)" "$@"
cmake --build build
arm-none-eabi-size build/{sram,mcuboot}.elf
python3 tools/check_build.py
