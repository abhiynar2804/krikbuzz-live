import { Router } from "express";
import type { Summary } from "../ai/summary.js";
import { DEMO_MATCH_ID } from "../sim/simulator.js";

export function summaryRouter(summary: (matchId: string) => Promise<Summary | null>) {
  const router = Router();
  router.get("/:id/summary", async (req, res) => {
    if (req.params.id !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json({ summary: await summary(DEMO_MATCH_ID) });
  });
  return router;
}
