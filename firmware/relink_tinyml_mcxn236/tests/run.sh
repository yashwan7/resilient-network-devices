#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
c++ -std=c++17 -Wall -Wextra -Werror -ffp-contract=off -fsanitize=address,undefined -Isource \
  source/relink_preprocessing.cpp source/relink_protocol.cpp tests/host.cpp -o build/test_host
build/test_host
