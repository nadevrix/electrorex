#!/usr/bin/env bash
# Builds and runs the host test suite against docs/protocol-test-vectors.json.
# Usage: ./run.sh            (needs g++, gcc and python3)
# The cable test also needs ArduinoJson: ARDUINOJSON=/path/to/ArduinoJson/src ./run.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$HERE/../../src"
VECTORS="${VECTORS:-$HERE/../../../../docs/protocol-test-vectors.json}"
OUT="${OUT:-$(mktemp -d)}"

python3 -I "$HERE/gen_vectors.py" "$VECTORS" "$OUT/vectors.h"

FLAGS=(-DELECTROREX_HOST_TEST -Wall -Wextra -O2 -I"$SRC" -I"$OUT")
gcc "${FLAGS[@]}" -std=c11 -c "$SRC/ElectrorexUECC.c" -o "$OUT/uecc.o"
g++ "${FLAGS[@]}" -std=c++17 \
  "$HERE/test_protocol.cpp" \
  "$SRC/ElectrorexCrypto.cpp" \
  "$SRC/ElectrorexEip712.cpp" \
  "$SRC/ElectrorexEcdsa.cpp" \
  "$SRC/ElectrorexProtocol.cpp" \
  "$OUT/uecc.o" -o "$OUT/test_protocol"
"$OUT/test_protocol"

for dir in "${ARDUINOJSON:-}" "$HOME/Arduino/libraries/ArduinoJson/src" "$HOME"/.cache/electrorex-arduino/*/user/libraries/ArduinoJson/src; do
  [ -n "$dir" ] && [ -f "$dir/ArduinoJson.h" ] || continue
  g++ "${FLAGS[@]}" -fsanitize=address,undefined -g -Wno-maybe-uninitialized -std=c++17 -I"$HERE/arduino" -isystem "$dir" \
    "$HERE/test_cable.cpp" \
    "$SRC/ElectrorexSerial.cpp" \
    "$SRC/ElectrorexRelay.cpp" \
    "$SRC/ElectrorexTypes.cpp" \
    "$SRC/ElectrorexProtocol.cpp" \
    "$SRC/ElectrorexCrypto.cpp" \
    "$SRC/ElectrorexEip712.cpp" \
    -o "$OUT/test_cable"
  exec "$OUT/test_cable"
done
echo "cable test skipped: ArduinoJson not found (set ARDUINOJSON)"
