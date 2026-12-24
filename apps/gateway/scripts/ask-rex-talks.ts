/**
 * Has several conversations at once with the real model. Each request changes the machine of the one before, so each
 * answer must bring a card: text that only looks like one leaves the person with nothing to approve.
 */
import "../test/env.js";
import { answer, type AssistantMessage } from "../src/assistant/assistant.js";
import { chosenModel } from "../src/assistant/chosen.js";
import { createTestDb } from "../test/helpers.js";

const TALKS = [
  ["quiero una rueda para mi hámster que le compre comida cuando apriete un botón", "ponle también un pito cuando sirve", "y una luz verde mientras sirve", "que pague 0.002 en vez de eso"],
  ["a soda machine paid with crypto", "it should also take coins", "add a beep when it delivers", "make the price 0.003 ETH"],
  ["una puerta que se abra cuando alguien paga 1 USDC", "que se abra 8 segundos", "agrégale un botón para salir", "y que quede anotado en la blockchain cada venta"],
  ["riega mi jardín cuando la tierra esté seca", "que riegue 20 segundos", "ponle una luz azul cuando riega", "y que anote la humedad en la cadena"],
];
const TIMES = 3;

const ai = chosenModel();
if (!ai) throw new Error("Set ANTHROPIC_API_KEY, or AI_URL, AI_MODEL and AI_KEY");
const db = await createTestDb();
const { rows: [user] } = await db.query<{ id: string }>("INSERT INTO users (username, password_hash) VALUES ('ask','x') RETURNING id");
let [asked, wrong] = [0, 0];
await Promise.all(
  Array.from({ length: TIMES }, () => TALKS).flat().map(async (talk) => {
    const history: AssistantMessage[] = [];
    for (const [i, say] of talk.entries()) {
      const { content, proposal } = await answer({ db, ai, userId: user!.id, history, message: say });
      asked++;
      if (proposal?.type !== "machine" || /[{[]/.test(content)) {
        wrong++;
        console.log(`✘ "${say}": ${content.replace(/\n+/g, " ")}`);
      }
      history.push({ id: "1", role: "user", content: say, proposal: null, outcome: null }, { id: "2", role: "assistant", content, proposal, outcome: i % 2 ? "done" : null });
    }
  })
);
console.log(`${asked - wrong} of ${asked} right`);
await db.close();
process.exit(wrong ? 1 : 0);
