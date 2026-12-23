/** Words that nearly every sentence has. Enough to tell apart the languages people write in most. */
const COMMON: Record<string, string[]> = {
  English: ["the", "a", "an", "my", "it", "is", "of", "to", "and", "with", "when", "what", "why", "how", "someone", "for", "on", "that", "did", "i", "in", "at"],
  Spanish: ["el", "la", "los", "las", "un", "una", "de", "del", "que", "qué", "con", "cuando", "mi", "por", "para", "y", "en", "se", "al", "es", "a", "lo", "quiero"],
  Portuguese: ["o", "os", "as", "um", "uma", "de", "do", "da", "que", "com", "quando", "meu", "minha", "por", "para", "e", "em", "se", "não", "é", "a", "quero"],
  French: ["le", "la", "les", "un", "une", "de", "du", "des", "que", "qui", "avec", "quand", "mon", "ma", "pour", "et", "en", "est", "à", "je", "il"],
};

/** Models follow the language of the names around a question instead of the one of the question. Null when it is not clear. */
export function languageOf(text: string): string | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const [first, second] = Object.entries(COMMON)
    .map(([language, common]) => ({ language, score: words.filter((w) => common.includes(w)).length }))
    .sort((a, b) => b.score - a.score);
  return first!.score >= 2 && first!.score > second!.score ? first!.language : null;
}
