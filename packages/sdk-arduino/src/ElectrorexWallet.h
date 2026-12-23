// Electrorex Arduino SDK - the wallet of a board (docs/02-hardware-protocol.md §3.6).
// The board says what it wants to do; Electrorex keeps the key, signs, pays the network
// fee and sends it to Arbitrum. What is spent comes out of the wallet's own balance.
// SPDX-License-Identifier: MIT
#pragma once

#include "ElectrorexTypes.h"

class ElectrorexDevice;

// Use it through the device: board.wallet.send(...). Every call talks to the gateway and
// returns when it answers (normally well under a second).
class ElectrorexWallet {
 public:
  explicit ElectrorexWallet(ElectrorexDevice& device) : device_(device) {}

  // "0x..." address of this board, always the same; "" if the gateway cannot be reached.
  const char* address();

  // Balance as text, e.g. "0.05". token: nullptr for ETH, a symbol such as "USDC" or a
  // token contract address. "" on error (see error()). Valid until the next balance() call.
  const char* balance(const char* token = nullptr);

  // Pays someone. amount is text in whole units: "0.01" is 0.01 ETH, not wei.
  ElectrorexResult send(const char* to, const char* amount, const char* token = nullptr,
                        const char* eventId = nullptr);

  // Charges someone: true once amount has reached this wallet, false if the time ran out.
  // Call it again to keep waiting: what arrived between two calls still counts, and what is
  // paid above the price is kept for the next one. Do not spend from the wallet meanwhile.
  bool waitForPayment(const char* amount, const char* token = nullptr, uint32_t timeoutMs = 60000);

  // Gives an NFT that this wallet owns to someone else.
  ElectrorexResult sendNft(const char* contract, const char* tokenId, const char* to, const char* eventId = nullptr);

  // Calls any contract as this wallet: buy, sell, approve, vote...
  //   function  Solidity signature with its types, e.g. "buy(uint256)"
  //   argsJson  JSON array, e.g. "[7]" or "[\"0xabc...\", \"1000000000000000000\"]".
  //             Send large numbers as text.
  //   value     ETH to pay with the call, e.g. "0.002"; nullptr when it is free
  ElectrorexResult call(const char* contract, const char* function, const char* argsJson = "[]",
                        const char* value = nullptr, const char* eventId = nullptr);

  // Reads a contract without sending anything. function includes what it returns, e.g.
  // "priceOf(uint256) returns (uint256)". The answer is in out["result"]; large numbers
  // come as text.
  bool read(const char* contract, const char* function, const char* argsJson, JsonDocument& out);

  // Signs a text (EIP-191), e.g. to prove who this board is. "" on error.
  const char* sign(const char* message);

  // Waits until an action is confirmed on Arbitrum. False if it failed or if the time ran
  // out; an action that ran out of time is not cancelled, so check it again with wait().
  bool wait(const ElectrorexResult& action, uint32_t timeoutMs = 20000);

  // Reason of the last failure, in words; "" after a success.
  const char* error() const;

 private:
  bool fetchBalance(const char* token);
  ElectrorexResult act(const char* path, JsonDocument& body, const char* eventId);

  ElectrorexDevice& device_;
  char balance_[80] = {0};
  char signature_[133] = {0};
  char since_[80] = {0};        // what the wallet held when it began to charge
  char chargeToken_[43] = {0};  // in which token
};
