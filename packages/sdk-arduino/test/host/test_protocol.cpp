// Host test suite for the Electrorex Arduino SDK protocol and crypto code.
// Asserts every value in docs/protocol-test-vectors.json. Run with ./run.sh.
#include <stdio.h>
#include <string.h>

#include "ElectrorexCrypto.h"
#include "ElectrorexEcdsa.h"
#include "ElectrorexEip712.h"
#include "ElectrorexProtocol.h"
#include "vectors.h"

using namespace electrorex;

static int failures = 0;
static int checks = 0;

static void check(bool ok, const char* name) {
  ++checks;
  printf("%s  %s\n", ok ? "PASS" : "FAIL", name);
  if (!ok) ++failures;
}

static bool hexEquals(const uint8_t* bytes, size_t len, const char* expected) {
  char hex[2 * 64 + 1];
  toHex(bytes, len, hex);
  if (expected[0] == '0' && expected[1] == 'x') expected += 2;
  if (strcasecmp(hex, expected) != 0) {
    printf("      got      %s\n      expected %s\n", hex, expected);
    return false;
  }
  return true;
}

static bool strEquals(const char* got, const char* expected) {
  if (strcmp(got, expected) != 0) {
    printf("      got      %s\n      expected %s\n", got, expected);
    return false;
  }
  return true;
}

static void testHashPrimitives() {
  uint8_t out[32];
  keccak256("", 0, out);
  check(hexEquals(out, 32, "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"), "keccak256(\"\")");
  Sha256 sha;
  sha.update("abc");
  sha.final(out);
  check(hexEquals(out, 32, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"), "sha256(\"abc\")");
  // Multi-block keccak input (> 136 bytes) to exercise the absorb loop.
  char longText[300];
  memset(longText, 'a', sizeof(longText));
  Keccak256 k;
  k.update(longText, 100);
  k.update(longText + 100, 200);
  uint8_t streamed[32];
  k.final(streamed);
  keccak256(longText, sizeof(longText), out);
  check(memcmp(out, streamed, 32) == 0, "keccak256 streaming == one-shot (300 bytes)");
}

static void testHttpSignature() {
  char hex[65];
  signRequest(HTTP_SECRET, HTTP_TIMESTAMP, HTTP_METHOD, HTTP_PATH, HTTP_ROUTE, HTTP_BODY, strlen(HTTP_BODY), hex);
  check(strEquals(hex, HTTP_SIGNATURE), "http_signed_request.signature_hex");

  // The canonical string must be exactly what the vector documents.
  HmacSha256 h;
  h.begin(HTTP_SECRET);
  h.update(HTTP_CANONICAL);
  uint8_t mac[32];
  h.final(mac);
  check(hexEquals(mac, 32, HTTP_SIGNATURE), "http_signed_request.canonical");
}

static void testWsSignature() {
  char hex[65];
  signWsChallenge(WS_SECRET, WS_CHALLENGE, WS_ROUTE, hex);
  check(strEquals(hex, WS_SIG), "ws_auth.sig_hex");
}

static void testDecimal() {
  uint8_t word[32];
  uint8_t decimals = 0;
  bool ok = parseDecimal(EDGE_VALUE, word, &decimals);
  // -325 as int256 two's complement
  uint8_t expected[32];
  memset(expected, 0xff, 32);
  expected[30] = 0xfe;
  expected[31] = 0xbb;
  check(ok && decimals == EDGE_MSG_DECIMALS && memcmp(word, expected, 32) == 0 && EDGE_MSG_VALUE == -325,
        "parseDecimal(\"-3.25\") == -325, decimals 2");
  ok = parseDecimal("12", word, &decimals);
  check(ok && decimals == 0 && word[31] == 12 && word[0] == 0, "parseDecimal(\"12\") == 12, decimals 0");
  ok = parseDecimal("-0", word, &decimals);
  bool allZero = true;
  for (int i = 0; i < 32; ++i) allZero &= word[i] == 0;
  check(ok && allZero, "parseDecimal(\"-0\") == 0");
  const char* bad[] = {"", "-", "1.", ".5", "--1", "1.2.3", "1e5", "+1", " 1", "1.1234567890123456789",
                       "1234567890123456789012345678901234567890123456789012345678901"};
  bool allRejected = true;
  for (const char* b : bad) {
    if (parseDecimal(b, word, &decimals)) {
      printf("      accepted invalid value \"%s\"\n", b);
      allRejected = false;
    }
  }
  check(allRejected, "parseDecimal rejects invalid values");
  check(parseDecimal("123456789012345678901234567890123456789012345678901234567890.123456789012345678", word,
                     &decimals) == false,
        "parseDecimal rejects values that overflow int256");
  check(parseDecimal("12345678901234567890123456789012345678901234567890123456.123456789012345678", word,
                     &decimals) && decimals == 18,
        "parseDecimal accepts 74 significant digits");
}

static void testValidators() {
  check(validEventId("a1b2c3d4.12.7") && validEventId("evt_01J9X8A1") && !validEventId("") &&
            !validEventId("has space") && !validEventId("x/y"),
        "validEventId");
  check(validUnit("BOB") && validUnit("degC") && !validUnit("") && !validUnit("seventeen-chars!!"), "validUnit");
  check(validAddress("0x2c7536E3605D9C16a7a3D7b1898e529396a65c23") && !validAddress("0x123") &&
            !validAddress("2c7536E3605D9C16a7a3D7b1898e529396a65c23"),
        "validAddress");
  char buf[16];
  formatCents(-325, buf, sizeof(buf));
  bool a = strcmp(buf, "-3.25") == 0;
  formatCents(500, buf, sizeof(buf));
  bool b = strcmp(buf, "5.00") == 0;
  formatCents(-5, buf, sizeof(buf));
  bool c = strcmp(buf, "-0.05") == 0;
  check(a && b && c, "formatCents");
}

static void testDeviceId() {
  uint8_t routeHash[32];
  keccak256(EDGE_ROUTE, strlen(EDGE_ROUTE), routeHash);
  check(hexEquals(routeHash, 32, EDGE_ROUTE_HASH), "edge_record_event.route_hash");
  uint8_t enc[64] = {0};
  fromHex(EDGE_OWNER, enc + 12, 20);
  memcpy(enc + 32, routeHash, 32);
  uint8_t deviceId[32];
  keccak256(enc, sizeof(enc), deviceId);
  check(hexEquals(deviceId, 32, EDGE_DEVICE_ID), "edge_record_event.device_id");
  uint8_t subjectHash[32];
  keccak256(EDGE_SUBJECT, strlen(EDGE_SUBJECT), subjectHash);
  check(hexEquals(subjectHash, 32, EDGE_MSG_SUBJECT_HASH), "edge_record_event.message.subjectHash");
  uint8_t payloadHash[32];
  keccak256(EDGE_DATA_JSON, strlen(EDGE_DATA_JSON), payloadHash);
  check(hexEquals(payloadHash, 32, EDGE_MSG_PAYLOAD_HASH), "edge_record_event.message.payloadHash");
  uint8_t kind = 99;
  check(kindCode(EDGE_KIND, &kind) && kind == EDGE_MSG_KIND, "edge_record_event.message.kind");
}

static void testEdgeSignature() {
  Eip712Domain domain;
  domain.name = EDGE_DOMAIN_NAME;
  domain.version = EDGE_DOMAIN_VERSION;
  domain.chainId = EDGE_CHAIN_ID;
  fromHex(EDGE_REGISTRY, domain.verifyingContract, 20);

  RecordEventMessage msg;
  fromHex(EDGE_DEVICE_ID, msg.deviceId, 32);
  kindCode(EDGE_KIND, &msg.kind);
  msg.subject = EDGE_SUBJECT;
  msg.value = EDGE_VALUE;
  msg.unit = EDGE_UNIT;
  msg.dataJson = EDGE_DATA_JSON;
  msg.nonce = EDGE_NONCE;
  msg.deadline = EDGE_DEADLINE;

  uint8_t digest[32];
  check(recordEventDigest(domain, msg, digest) && hexEquals(digest, 32, EDGE_DIGEST),
        "edge_record_event.eip712_digest");

  uint8_t priv[32];
  fromHex(EDGE_PRIVATE_KEY, priv, 32);
  uint8_t pub[64];
  check(ecdsaPublicKey(priv, pub), "public key from private_key");
  char address[43];
  addressFromPublicKey(pub, address);
  check(strEquals(address, EDGE_DEVICE_WALLET), "edge_record_event.device_wallet (EIP-55)");

  uint8_t sig[64];
  check(ecdsaSignDigest(priv, digest, sig), "ecdsaSignDigest");
  check(ecdsaVerifyDigest(pub, digest, sig), "signature verifies (uECC_verify)");

  uint8_t halfN[32] = {0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                       0xff, 0xff, 0xff, 0xff, 0xff, 0x5d, 0x57, 0x6e, 0x73, 0x57, 0xa4,
                       0x50, 0x1d, 0xdf, 0xe9, 0x2f, 0x46, 0x68, 0x1b, 0x20, 0xa0};
  check(memcmp(sig + 32, halfN, 32) <= 0, "signature is low-s");

  // RFC 6979 makes the signature deterministic: r||s must equal the reference vector
  // (produced by ethers.js); the vector's trailing v byte is recovered by the gateway.
  uint8_t ref[65];
  fromHex(EDGE_SIGNATURE, ref, 65);
  check(memcmp(sig, ref, 64) == 0, "r||s equals edge_record_event.signature (RFC 6979)");

  // High-s input is normalized and still verifies.
  uint8_t high[64];
  memcpy(high, sig, 64);
  normalizeLowS(high);  // no-op on low-s
  // s' = n - s
  static const uint8_t n[32] = {0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
                                0xff, 0xff, 0xff, 0xff, 0xfe, 0xba, 0xae, 0xdc, 0xe6, 0xaf, 0x48,
                                0xa0, 0x3b, 0xbf, 0xd2, 0x5e, 0x8c, 0xd0, 0x36, 0x41, 0x41};
  int borrow = 0;
  for (int i = 31; i >= 0; --i) {
    int v = n[i] - high[32 + i] - borrow;
    borrow = v < 0;
    high[32 + i] = static_cast<uint8_t>(v + (borrow ? 256 : 0));
  }
  bool changed = normalizeLowS(high);
  check(changed && memcmp(high, sig, 64) == 0, "normalizeLowS maps n-s back to s");

  // A tampered digest must not verify.
  digest[0] ^= 1;
  check(!ecdsaVerifyDigest(pub, digest, sig), "tampered digest is rejected");
}

int main() {
  testHashPrimitives();
  testHttpSignature();
  testWsSignature();
  testDecimal();
  testValidators();
  testDeviceId();
  testEdgeSignature();
  printf("\n%d checks, %d failures\n", checks, failures);
  return failures == 0 ? 0 : 1;
}
