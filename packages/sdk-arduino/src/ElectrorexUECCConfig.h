// Electrorex Arduino SDK - build configuration for the vendored micro-ecc.
// Only secp256k1 is compiled in; everything else is disabled to save flash.
// SPDX-License-Identifier: MIT
#pragma once

#define uECC_SUPPORTS_secp160r1 0
#define uECC_SUPPORTS_secp192r1 0
#define uECC_SUPPORTS_secp224r1 0
#define uECC_SUPPORTS_secp256r1 0
#define uECC_SUPPORTS_secp256k1 1
#define uECC_SUPPORT_COMPRESSED_POINT 0

// The edge signer (Level 2) is built for ESP32 and for the host test suite. Define
// ELECTROREX_ENABLE_EDGE in your build flags to force it on another 32-bit target.
#if defined(ESP32) || defined(ELECTROREX_HOST_TEST) || defined(ELECTROREX_ENABLE_EDGE)
#define ELECTROREX_HAS_EDGE 1
#else
#define ELECTROREX_HAS_EDGE 0
#endif

/* The ESP32 core links its own copy of micro-ecc (Bluetooth), so ours has its own names. */
#define uECC_compress erx_uECC_compress
#define uECC_compute_public_key erx_uECC_compute_public_key
#define uECC_curve_G erx_uECC_curve_G
#define uECC_curve_b erx_uECC_curve_b
#define uECC_curve_n erx_uECC_curve_n
#define uECC_curve_num_bits erx_uECC_curve_num_bits
#define uECC_curve_num_bytes erx_uECC_curve_num_bytes
#define uECC_curve_num_n_bits erx_uECC_curve_num_n_bits
#define uECC_curve_num_n_bytes erx_uECC_curve_num_n_bytes
#define uECC_curve_num_n_words erx_uECC_curve_num_n_words
#define uECC_curve_num_words erx_uECC_curve_num_words
#define uECC_curve_p erx_uECC_curve_p
#define uECC_curve_private_key_size erx_uECC_curve_private_key_size
#define uECC_curve_public_key_size erx_uECC_curve_public_key_size
#define uECC_decompress erx_uECC_decompress
#define uECC_generate_random_int erx_uECC_generate_random_int
#define uECC_get_rng erx_uECC_get_rng
#define uECC_make_key erx_uECC_make_key
#define uECC_point_mult erx_uECC_point_mult
#define uECC_secp160r1 erx_uECC_secp160r1
#define uECC_secp192r1 erx_uECC_secp192r1
#define uECC_secp224r1 erx_uECC_secp224r1
#define uECC_secp256k1 erx_uECC_secp256k1
#define uECC_secp256r1 erx_uECC_secp256r1
#define uECC_set_rng erx_uECC_set_rng
#define uECC_shared_secret erx_uECC_shared_secret
#define uECC_sign erx_uECC_sign
#define uECC_sign_deterministic erx_uECC_sign_deterministic
#define uECC_sign_with_k erx_uECC_sign_with_k
#define uECC_sign_with_k_internal erx_uECC_sign_with_k_internal
#define uECC_valid_point erx_uECC_valid_point
#define uECC_valid_public_key erx_uECC_valid_public_key
#define uECC_verify erx_uECC_verify
#define uECC_vli_add erx_uECC_vli_add
#define uECC_vli_bytesToNative erx_uECC_vli_bytesToNative
#define uECC_vli_clear erx_uECC_vli_clear
#define uECC_vli_cmp erx_uECC_vli_cmp
#define uECC_vli_cmp_unsafe erx_uECC_vli_cmp_unsafe
#define uECC_vli_equal erx_uECC_vli_equal
#define uECC_vli_isZero erx_uECC_vli_isZero
#define uECC_vli_mmod erx_uECC_vli_mmod
#define uECC_vli_mmod_fast erx_uECC_vli_mmod_fast
#define uECC_vli_modAdd erx_uECC_vli_modAdd
#define uECC_vli_modInv erx_uECC_vli_modInv
#define uECC_vli_modMult erx_uECC_vli_modMult
#define uECC_vli_modMult_fast erx_uECC_vli_modMult_fast
#define uECC_vli_modSquare erx_uECC_vli_modSquare
#define uECC_vli_modSquare_fast erx_uECC_vli_modSquare_fast
#define uECC_vli_modSub erx_uECC_vli_modSub
#define uECC_vli_mod_sqrt erx_uECC_vli_mod_sqrt
#define uECC_vli_mult erx_uECC_vli_mult
#define uECC_vli_nativeToBytes erx_uECC_vli_nativeToBytes
#define uECC_vli_numBits erx_uECC_vli_numBits
#define uECC_vli_rshift1 erx_uECC_vli_rshift1
#define uECC_vli_set erx_uECC_vli_set
#define uECC_vli_square erx_uECC_vli_square
#define uECC_vli_sub erx_uECC_vli_sub
#define uECC_vli_testBit erx_uECC_vli_testBit
