// Electrorex Arduino SDK - ElectrorexSerial: the wallet of a board without internet
// (Arduino Uno, Nano, Mega...). It talks through a cable, one JSON object per line
// (docs/02-hardware-protocol.md §7), to whatever gives it internet: a Wi-Fi module running
// the WiFiModule example, or a computer running a bridge. The board holds no secrets.
// SPDX-License-Identifier: MIT
#pragma once

#include "ElectrorexTypes.h"

// Maximum length of an incoming line; longer lines are dropped. An Arduino Uno has 2 KB of
// memory in total: with 256, read() brings back about 200 characters.
#if defined(__AVR__)
#define ELECTROREX_SERIAL_LINE_MAX 256
#define ELECTROREX_SERIAL_ERROR_MAX 64
#else
#define ELECTROREX_SERIAL_LINE_MAX 512
#define ELECTROREX_SERIAL_ERROR_MAX 161
#endif

class ElectrorexSerial {
 public:
  // port: the cable to the Wi-Fi module or to the computer, already begun.
  explicit ElectrorexSerial(Stream& port);

  // Optional: initializes the persistent event-id counter. Called on first use otherwise.
  void begin();

  // Reads incoming lines and dispatches commands. Call it on every loop() iteration.
  void loop();

  void onCommand(ElectrorexCommandCallback callback) { commandCallback_ = callback; }
  void onTxResult(ElectrorexTxResultCallback callback) { txCallback_ = callback; }

  // --- Wallet: actions. The line is written and ELECTROREX_SENT is returned. To know how it
  // ended, use wait() or onTxResult().

  // Pays someone. amount is text in whole units ("0.01"); token is nullptr for ETH, a
  // symbol such as "USDC" or a token address.
  ElectrorexResult send(const char* to, const char* amount, const char* token = nullptr,
                        const char* eventId = nullptr);
  // Gives an NFT that this wallet owns to someone else.
  ElectrorexResult sendNft(const char* contract, const char* tokenId, const char* to, const char* eventId = nullptr);
  // Calls any contract: call(store, "buy(uint256)", "[7]", "0.002"). value is ETH to pay.
  ElectrorexResult call(const char* contract, const char* function, const char* argsJson = "[]",
                        const char* value = nullptr, const char* eventId = nullptr);

  // Waits until an action is confirmed on Arbitrum. False if it failed or if the time ran
  // out; an action that ran out of time is not cancelled, so check it again with wait().
  bool wait(const ElectrorexResult& action, uint32_t timeoutMs = 20000);

  // --- Wallet: questions. They wait for the answer, normally under a second. Orders that
  // arrive meanwhile are attended, so onCommand() can run in the middle.
  // A text they return is valid until the next question, and "" on error (see error()).

  // "0x..." address of this board, always the same.
  const char* address();
  // Balance such as "0.05". token: nullptr for ETH, a symbol such as "USDC" or an address.
  const char* balance(const char* token = nullptr);
  // Charges someone: true once amount has reached this wallet, false if the time ran out.
  // Call it again to keep waiting: what arrived between two calls still counts, and what is
  // paid above the price is kept for the next one. Do not spend from the wallet meanwhile.
  bool waitForPayment(const char* amount, const char* token = nullptr, uint32_t timeoutMs = 60000);
  // Reads a contract for free: read(store, "priceOf(uint256) returns (uint256)", "[7]").
  // Several values come together as JSON text.
  const char* read(const char* contract, const char* function, const char* argsJson = "[]");
  // Signs a text (EIP-191), e.g. to prove who this board is.
  const char* sign(const char* message);

  // Reason of the last failure, in words; "" after a success.
  const char* error() const { return error_; }

  // --- Records and linked contracts

  // Records data on-chain through the bridge (SIGN_EVENT). value is a decimal string
  // such as "5.00" or "-3.25". dataJson must be a JSON object. Returns ELECTROREX_SENT
  // once the line is written; the on-chain outcome arrives later via onTxResult().
  ElectrorexResult recordEvent(const char* subject, const char* value, const char* unit,
                               const char* dataJson = "{}", const char* kind = ELECTROREX_KIND_DEVICE_RECORD,
                               const char* eventId = nullptr);

  // Calls functionName on contractTarget as this device (CALL_CONTRACT, custodial).
  // argsJson is a JSON array, e.g. "[\"0xabc...\", 500]".
  ElectrorexResult callContract(const char* contractTarget, const char* functionName, const char* argsJson,
                                const char* dataJson = "{}", const char* eventId = nullptr);

  // Acknowledges a command: "OK" when ok is true, "FAILED" otherwise. dataJson is a
  // JSON object returned to the caller of the command.
  bool ack(const ElectrorexCommand& cmd, bool ok, const char* dataJson = "{}");
  bool ack(const char* commandId, const char* status, const char* dataJson = "{}");

  // Writes the next auto-generated event id into out (see EventIdGenerator).
  void nextEventId(char* out, size_t outSize) { ids_.next(out, outSize); }

  // AVR/ESP8266: EEPROM offset of the 16 bytes used for the boot counter (call before begin()).
  void setEepromOffset(int offset) { ids_.setEepromOffset(offset); }
  // ESP32: Preferences namespace used for the boot counter (call before begin()).
  void setNvsNamespace(const char* ns) { ids_.setNvsNamespace(ns); }

 private:
  // A question waiting for its answer. It lives in the stack of whoever asks, so an order
  // attended in the middle can ask too.
  struct Question {
    uint32_t id;
    char* value;  // from malloc(), so it takes only what the answer needs
    bool answered;
    bool ok;
    bool paid;
    bool again;  // the same question can work later
    Question* next;
  };

  ElectrorexResult result(bool ok, ElectrorexStatus status);
  ElectrorexResult invalid(const __FlashStringHelper* error);
  ElectrorexResult sent();
  void setError(const __FlashStringHelper* error);
  const char* resolveEventId(const char* eventId);
  void handleLine(size_t length);
  void handleAnswer(size_t length);
  void handleTxResult(size_t length);
  bool lineIs(const __FlashStringHelper* type) const;
  bool startAction(const __FlashStringHelper* action, const char* eventId);
  template <typename Fields>
  Question ask(const __FlashStringHelper* what, Fields fields);
  template <typename Fields>
  const char* text(const __FlashStringHelper* what, Fields fields);
  void pause(uint32_t ms);
  void field(const __FlashStringHelper* name, const char* text);
  void printString(const char* text);

  Stream& port_;
  electrorex::EventIdGenerator ids_;
  electrorex::CommandDeduper deduper_;
  ElectrorexCommandCallback commandCallback_ = nullptr;
  ElectrorexTxResultCallback txCallback_ = nullptr;
  char line_[ELECTROREX_SERIAL_LINE_MAX];
  uint16_t lineLen_ = 0;
  bool overflow_ = false;
  char eventId_[65];
  char error_[ELECTROREX_SERIAL_ERROR_MAX];
  char* answer_ = nullptr;
  Question* questions_ = nullptr;
  uint16_t asked_ = 0;
  char since_[32];            // what the wallet held when it began to charge
  uint32_t chargeToken_ = 0;  // in which token
  uint32_t settled_ = 0;      // last action known to have ended
  bool settledOk_ = false;
};
