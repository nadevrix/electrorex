/* Electrorex Arduino SDK - compiles the vendored micro-ecc (BSD-2-Clause, see
 * vendor/micro-ecc/LICENSE.txt) only on targets that use the Level 2 edge signer.
 * The upstream uECC.c is shipped unmodified as vendor/micro-ecc/uECC.c.inc so the
 * Arduino builder does not compile it on its own for every board (e.g. AVR). */
#include "ElectrorexUECCConfig.h"

#if ELECTROREX_HAS_EDGE
#if defined(__GNUC__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wsign-compare"
#endif
#include "vendor/micro-ecc/uECC.c.inc"
#if defined(__GNUC__)
#pragma GCC diagnostic pop
#endif
#endif
