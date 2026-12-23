import { AiUnavailableError, readAnswer, type Ai as Model } from "../../../gateway/src/assistant/model.js";

/** An open model that Cloudflare runs itself. The free plan pays some answers a day, without any key. */
const MODEL = "@cf/openai/gpt-oss-120b";

export const workersAi = (ai: Ai): Model => async (request) => {
  try {
    return readAnswer(await ai.run(MODEL, request as never));
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    const text = String(err);
    throw new AiUnavailableError(/\b(4006|3036)\b|daily free|allocation/i.test(text), text.slice(0, 300));
  }
};
