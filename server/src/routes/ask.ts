import { Router } from "express";
import { chatLimiter } from "../services/chat.js";
import { DEMO_MATCH_ID } from "../sim/simulator.js";
import { requireAuth } from "./middleware.js";

export type Ask = (matchId: string, question: string) => Promise<string>;

export function askRouter(ask: Ask, jwtSecret: string) {
  const router = Router();
  // Same window as chat, to protect the LLM quota
  const reserve = chatLimiter();

  router.post("/:id/ask", requireAuth(jwtSecret), async (req, res) => {
    if (req.params.id !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    const { question } = req.body ?? {};
    if (typeof question !== "string" || !question.trim() || question.length > 300) {
      res.status(400).json({ error: "Ask a question of 1–300 characters" });
      return;
    }
    const retry = reserve(res.locals.userId);
    if (retry) {
      res.set("Retry-After", String(retry)).status(429).json({ error: "Slow down. Try again in " + retry + "s." });
      return;
    }
    res.json({ answer: await ask(DEMO_MATCH_ID, question.trim()) });
  });
  return router;
}
