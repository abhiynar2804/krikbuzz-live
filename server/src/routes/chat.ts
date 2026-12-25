import { Router } from "express";
import { chatLimiter, type ChatMessage, type ChatRepo } from "../services/chat.js";
import { DEMO_MATCH_ID } from "../sim/simulator.js";
import { requireAuth } from "./middleware.js";

export interface ChatDeps {
  repo: ChatRepo;
  isAbusive(text: string): Promise<boolean>;
  publish(message: ChatMessage): void;
}

export function chatRouter(chat: ChatDeps, jwtSecret: string) {
  const router = Router();
  const reserve = chatLimiter();

  router.get("/chat", async (req, res) => {
    const matchId = req.query.matchId ?? DEMO_MATCH_ID;
    if (matchId !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json({ messages: await chat.repo.recent(matchId) });
  });

  router.post("/chat", requireAuth(jwtSecret), async (req, res) => {
    const { matchId = DEMO_MATCH_ID, text } = req.body ?? {};
    if (matchId !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    if (typeof text !== "string" || !text.trim() || text.includes("\0") || [...text.trim()].length > 500) {
      res.status(400).json({ error: "Enter a message of 1–500 characters" });
      return;
    }
    const retry = reserve(res.locals.userId);
    if (retry) {
      res.set("Retry-After", String(retry)).status(429).json({ error: "Slow down. Try again in " + retry + "s." });
      return;
    }
    if (await chat.isAbusive(text.trim())) {
      res.status(422).json({ error: "Message blocked. Keep the chat respectful." });
      return;
    }
    const message = await chat.repo.insert(matchId, res.locals.userId, text.trim());
    chat.publish(message);
    res.status(201).json({ message });
  });
  return router;
}
