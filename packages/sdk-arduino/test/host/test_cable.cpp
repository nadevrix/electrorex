// A board without internet (ElectrorexSerial), the module that gives it internet (LineRelay) and a pretend
// gateway, joined by two cables. Time passes only while the board waits.
#include <functional>
#include <string>
#include <vector>

#include "ElectrorexProtocol.h"
#include "ElectrorexRelay.h"
#include "ElectrorexSerial.h"

static int failures = 0;
#define CHECK(ok) \
  do { \
    if (!(ok)) { \
      printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #ok); \
      ++failures; \
    } \
  } while (0)

struct Wire : Stream {
  std::string in;
  Wire* other = nullptr;
  using Print::write;
  size_t write(uint8_t c) override { return other->in += static_cast<char>(c), 1; }
  int available() override { return static_cast<int>(in.size()); }
  int read() override {
    if (in.empty()) return -1;
    int c = static_cast<uint8_t>(in[0]);
    in.erase(0, 1);
    return c;
  }
};

static uint32_t now = 0;
static std::function<void()> world;
uint32_t millis() { return now; }
uint32_t micros() { return now * 1000; }
void yield() {
  now += 5;
  world();
}

static Wire boardSide, moduleSide;
static electrorex::LineRelay relay;
static bool online = true;
static int loseLines = 0;
static std::vector<std::string> arrived;
static std::function<std::string(JsonDocument&)> gateway;

static void toBoard(const std::string& frame) {
  JsonDocument doc;
  deserializeJson(doc, frame);
  relay.deliver(doc);
}

static void runWorld() {
  while (const char* line = relay.nextLine()) {
    if (!online) {
      relay.refuse(line);
      continue;
    }
    if (loseLines > 0) {
      --loseLines;
      continue;
    }
    arrived.push_back(line);
    JsonDocument doc;
    deserializeJson(doc, line);
    std::string reply = gateway ? gateway(doc) : "";
    if (!reply.empty()) toBoard(reply);
  }
}

static std::string answer(JsonDocument& q, const std::string& rest) {
  return std::string("{\"t\":\"ANSWER\",\"id\":\"") + (q["id"] | "") + "\"," + rest + "}";
}
static std::string value(JsonDocument& q, const std::string& text) { return answer(q, "\"value\":\"" + text + "\""); }
static bool same(const char* a, const char* b) { return strcmp(a, b) == 0; }

static ElectrorexSerial* theBoard;
static int orders = 0;
static std::string balanceInOrder;

int main() {
  const char* SHOP = "0x000000000000000000000000000000000000bEEF";
  boardSide.other = &moduleSide;
  moduleSide.other = &boardSide;
  world = runWorld;
  relay.begin(moduleSide);
  // As in a sketch, it lives as long as the program.
  theBoard = new ElectrorexSerial(boardSide);
  ElectrorexSerial& board = *theBoard;

  // The reader of small objects.
  {
    char text[] = "{ \"a\" : \"x\\\"\\\\\\u0041\\u00e9\" ,\"n\":-1.5,\"l\":[1,\"]}\",{\"b\":2}],\"z\":null,\"e\":\"\" }";
    electrorex::FlatJson f(text, strlen(text));
    CHECK(f.next() && same(f.key, "a") && same(f.value, "x\"\\A?"));
    CHECK(f.next() && same(f.key, "n") && same(f.value, "-1.5"));
    CHECK(f.next() && same(f.key, "l") && same(f.value, "[1,\"]}\",{\"b\":2}]"));
    CHECK(f.next() && same(f.key, "z") && same(f.value, "null"));
    CHECK(f.next() && same(f.key, "e") && same(f.value, ""));
    CHECK(!f.next());
    for (const char* bad : {"", "{", "{}", "[1]", "{\"a\"", "{\"a\":", "{\"a\":\"x", "{\"a\":\"\\", "{\"a\":\"\\u00", "{\"a\":[1,2", "{a:1}"}) {
      std::string copy = bad;
      electrorex::FlatJson g(&copy[0], copy.size());
      CHECK(!g.next());
    }
  }

  // Questions.
  gateway = [](JsonDocument& q) -> std::string {
    std::string ask = q["ask"] | "";
    if (ask == "address") return value(q, "0xabc");
    if (ask == "balance") return q["token"].isNull() ? value(q, "0.05") : answer(q, "\"error\":\"Unknown token\"");
    if (ask == "read") return value(q, "[\\\"7\\\",true]");
    if (ask == "sign") return value(q, std::string("0x") + std::string(130, 'a'));
    return "";
  };
  CHECK(same(board.address(), "0xabc"));
  CHECK(same(board.balance(), "0.05") && same(board.error(), ""));
  CHECK(same(board.balance("DOGE"), "") && same(board.error(), "Unknown token"));
  CHECK(same(board.read(SHOP, "x() returns (uint256,bool)"), "[\"7\",true]"));
  CHECK(strlen(board.sign("say \"hi\"\n")) == 132);
  CHECK(arrived.back().find("say \\\"hi\\\"\\u000a") != std::string::npos);
  size_t before = arrived.size();
  CHECK(same(board.read("0x12", "x() returns (uint256)"), "") && same(board.error(), "invalid contract address"));
  CHECK(arrived.size() == before);

  // A line gets lost: it asks again. All of them get lost: it says so.
  loseLines = 1;
  CHECK(same(board.balance(), "0.05"));
  loseLines = 99;
  uint32_t start = now;
  CHECK(same(board.balance(), "") && strstr(board.error(), "no answer") && now - start >= 10000);
  loseLines = 0;

  // An answer longer than the line of the board is a reason, not silence. The relay cuts long errors.
  gateway = [](JsonDocument& q) { return value(q, std::string(600, 'x')); };
  CHECK(same(board.balance(), "") && strstr(board.error(), "too long"));
  gateway = [](JsonDocument& q) { return answer(q, "\"error\":\"" + std::string(600, 'x') + "\""); };
  CHECK(same(board.balance(), "") && strlen(board.error()) == 160);

  // Actions: confirmed by a notice, confirmed by asking, refused, and lost.
  gateway = [](JsonDocument& q) -> std::string {
    std::string id = q["event_id"] | "";
    if (q["t"] == "WALLET") return "{\"t\":\"TX_RESULT\",\"id\":\"" + id + "\",\"route\":\"a/b/c\",\"status\":\"TX_CONFIRMED\",\"tx\":\"0x1\",\"explorer_url\":\"https://x\"}";
    return "";
  };
  CHECK(board.wait(board.send(SHOP, "0.01")));
  int asked = 0;
  gateway = [&](JsonDocument& q) -> std::string {
    std::string id = q["event_id"] | "";
    if (q["t"] == "WALLET") return "{\"t\":\"TX_RESULT\",\"id\":\"" + id + "\",\"status\":\"QUEUED\",\"tx\":null}";
    return value(q, ++asked < 3 ? "SUBMITTED" : "TX_CONFIRMED");
  };
  CHECK(board.wait(board.call(SHOP, "buy(uint256)", "[7]", "0.002")) && asked == 3);
  gateway = [](JsonDocument& q) -> std::string {
    std::string id = q["event_id"] | "";
    if (q["t"] == "WALLET") return "{\"t\":\"TX_RESULT\",\"id\":\"" + id + "\",\"status\":\"REJECTED\",\"error\":\"Daily spending limit\"}";
    return value(q, "UNKNOWN");
  };
  CHECK(!board.wait(board.send(SHOP, "5")) && same(board.error(), "Daily spending limit"));
  gateway = [](JsonDocument& q) -> std::string { return q["t"] == "WALLET" ? "" : value(q, "UNKNOWN"); };
  CHECK(!board.wait(board.send(SHOP, "1"), 3000) && strstr(board.error(), "nothing was sent"));

  // Charging: it remembers where it was between two calls.
  std::string last;
  bool paid = false;
  gateway = [&](JsonDocument& q) -> std::string {
    last = q["since"] | "none";
    return answer(q, paid ? "\"value\":\"900\",\"paid\":true" : "\"value\":\"500\",\"paid\":false");
  };
  CHECK(!board.waitForPayment("0.1", nullptr, 3000) && last == "500" && same(board.error(), ""));
  paid = true;
  CHECK(board.waitForPayment("0.1", nullptr, 3000) && last == "500");
  CHECK(board.waitForPayment("0.1", "USDC", 3000) && last == "none");

  // Without internet nothing is kept for later, and it goes on when it comes back.
  online = false;
  CHECK(!board.wait(board.send(SHOP, "1")) && strstr(board.error(), "no connection"));
  CHECK(same(board.balance(), "") && strstr(board.error(), "no connection"));
  gateway = [](JsonDocument& q) { return answer(q, "\"value\":\"1\",\"paid\":true"); };
  auto normal = world;
  start = now;
  world = [&] {
    if (now - start > 5000) online = true;
    normal();
  };
  CHECK(board.waitForPayment("0.1", nullptr, 20000));
  world = normal;

  // An order arrives in the middle of a question, and asks something too.
  board.onCommand([](const ElectrorexCommand& cmd) {
    ++orders;
    balanceInOrder = theBoard->balance();
    theBoard->ack(cmd, strcmp(cmd.action, "OPEN") == 0 && (cmd.params["door"] | 0) == 2);
  });
  std::string held;
  gateway = [&](JsonDocument& q) -> std::string {
    if (q["t"] == "ACK") return "";
    if (q["ask"] == "address") {
      held = value(q, "0xabc");  // answered only after the question of the order
      std::string cmd = "{\"t\":\"CMD\",\"id\":\"cmd_1\",\"route\":\"a/b/c\",\"action\":\"OPEN\",\"params\":{\"door\":2},\"expires_at\":9}";
      toBoard(cmd);
      return cmd;  // twice: it must run once
    }
    toBoard(held);
    return value(q, "0.05");
  };
  CHECK(same(board.address(), "0xabc") && balanceInOrder == "0.05" && orders == 1);
  CHECK(arrived.back() == "{\"t\":\"ACK\",\"id\":\"cmd_1\",\"status\":\"OK\",\"data\":{}}");

  // What a board may not say does not reach the gateway.
  before = arrived.size();
  boardSide.print("booting...\n{\"t\":\"AUTH_HELLO\",\"route\":\"x/y/z\"}\n{\"t\":\"PING\"}\n{broken\n");
  boardSide.print(("{\"t\":\"ACK\",\"x\":\"" + std::string(600, 'x') + "\"}\n").c_str());
  runWorld();
  CHECK(arrived.size() == before);
  boardSide.print("{\"t\":\"ACK\",\"id\":\"1\"}\r\n");
  runWorld();
  CHECK(arrived.size() == before + 1);

  printf(failures ? "%d cable checks FAILED\n" : "cable: all checks passed\n", failures);
  return failures ? 1 : 0;
}
