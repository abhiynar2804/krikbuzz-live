import { classifyAbuse } from "../ai/gemini.js";

const blocked = /\b(?:fuck(?:ing|er|s)?|shit|asshole|bitch|bastard|idiot|moron|stupid|loser|chutiya|madarchod|bhenchod|kill yourself)\b/i;

function fallback(text: string) {
  return blocked.test(text.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " "));
}

export function createModerator(apiKey?: string, request = fetch) {
  return async (text: string): Promise<boolean> => {
    if (!apiKey) return fallback(text);
    try {
      return await classifyAbuse(text, apiKey, request);
    } catch {
      console.warn("Chat moderation unavailable, using local blocklist");
      return fallback(text);
    }
  };
}
