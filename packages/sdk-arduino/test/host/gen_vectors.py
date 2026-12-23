"""Turns docs/protocol-test-vectors.json into a C header for the host tests.

Usage: python3 gen_vectors.py <protocol-test-vectors.json> <out.h>
"""
import json
import sys


def c_str(value):
    # json.dumps escapes quotes, backslashes and control chars in a C-compatible way.
    return json.dumps(str(value), ensure_ascii=True)


def main():
    src, dst = sys.argv[1], sys.argv[2]
    with open(src, encoding="utf-8") as f:
        v = json.load(f)
    h = v["http_signed_request"]
    w = v["ws_auth"]
    e = v["edge_record_event"]
    lines = [
        "// Generated from docs/protocol-test-vectors.json by gen_vectors.py. Do not edit.",
        "#pragma once",
        f"#define HTTP_SECRET {c_str(h['secret'])}",
        f"#define HTTP_ROUTE {c_str(h['route'])}",
        f"#define HTTP_METHOD {c_str(h['method'])}",
        f"#define HTTP_PATH {c_str(h['path'])}",
        f"#define HTTP_TIMESTAMP {int(h['timestamp'])}u",
        f"#define HTTP_BODY {c_str(h['body'])}",
        f"#define HTTP_CANONICAL {c_str(h['canonical'])}",
        f"#define HTTP_SIGNATURE {c_str(h['signature_hex'])}",
        f"#define WS_SECRET {c_str(w['secret'])}",
        f"#define WS_ROUTE {c_str(w['route'])}",
        f"#define WS_CHALLENGE {c_str(w['challenge'])}",
        f"#define WS_SIG {c_str(w['sig_hex'])}",
        f"#define EDGE_PRIVATE_KEY {c_str(e['private_key'])}",
        f"#define EDGE_DEVICE_WALLET {c_str(e['device_wallet'])}",
        f"#define EDGE_OWNER {c_str(e['owner'])}",
        f"#define EDGE_ROUTE {c_str(e['route'])}",
        f"#define EDGE_ROUTE_HASH {c_str(e['route_hash'])}",
        f"#define EDGE_DEVICE_ID {c_str(e['device_id'])}",
        f"#define EDGE_DOMAIN_NAME {c_str(e['domain']['name'])}",
        f"#define EDGE_DOMAIN_VERSION {c_str(e['domain']['version'])}",
        f"#define EDGE_CHAIN_ID {int(e['domain']['chainId'])}ULL",
        f"#define EDGE_REGISTRY {c_str(e['domain']['verifyingContract'])}",
        f"#define EDGE_KIND {c_str(e['input']['kind'])}",
        f"#define EDGE_SUBJECT {c_str(e['input']['subject'])}",
        f"#define EDGE_VALUE {c_str(e['input']['value'])}",
        f"#define EDGE_UNIT {c_str(e['input']['unit'])}",
        f"#define EDGE_DATA_JSON {c_str(e['input']['data_json'])}",
        f"#define EDGE_NONCE {int(e['input']['nonce'])}ULL",
        f"#define EDGE_DEADLINE {int(e['input']['deadline'])}ULL",
        f"#define EDGE_MSG_KIND {int(e['message']['kind'])}",
        f"#define EDGE_MSG_SUBJECT_HASH {c_str(e['message']['subjectHash'])}",
        f"#define EDGE_MSG_VALUE {int(e['message']['value'])}LL",
        f"#define EDGE_MSG_DECIMALS {int(e['message']['decimals'])}",
        f"#define EDGE_MSG_PAYLOAD_HASH {c_str(e['message']['payloadHash'])}",
        f"#define EDGE_DIGEST {c_str(e['eip712_digest'])}",
        f"#define EDGE_SIGNATURE {c_str(e['signature'])}",
    ]
    with open(dst, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
