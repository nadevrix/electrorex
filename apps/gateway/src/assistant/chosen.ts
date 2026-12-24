import { config } from "../config/env.js";
import { claudeAi } from "./claude.js";
import { httpAi, inLine, type Ai } from "./model.js";

/** The model that the settings choose, or null: then there is no assistant. */
export function chosenModel(): Ai | null {
  const model = config.claude ? claudeAi(config.claude) : config.ai && httpAi(config.ai);
  return model && inLine(model);
}
