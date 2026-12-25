import { Router } from "express";
import { buckets, type PredictionRepo } from "../services/predictions.js";
import type { UserRepo } from "../services/users.js";
import { DEMO_MATCH_ID } from "../sim/simulator.js";
import { requireAuth } from "./middleware.js";

export function predictionRouter(repo: PredictionRepo, users: UserRepo, jwtSecret: string) {
  const router = Router();
  router.post("/predictions", requireAuth(jwtSecret), async (req, res) => {
    const userId = res.locals.userId;
    if (await users.findRole(userId) !== "fan") {
      res.status(403).json({ error: "Only fans can predict" });
      return;
    }
    const { matchId = DEMO_MATCH_ID, innings, over, bucket } = req.body ?? {};
    if (matchId !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    if (!Number.isSafeInteger(innings) || innings < 1 || !Number.isInteger(over) || over < 1 ||
        over > 20 || !buckets.includes(bucket)) {
      res.status(400).json({ error: "Provide innings, over (1–20) and bucket (0-5, 6-10 or 11+)" });
      return;
    }
    const prediction = { matchId, innings, over, bucket };
    const result = await repo.submit(userId, prediction);
    if (result !== "accepted") {
      res.status(409).json({ error: result === "duplicate" ? "Already predicted this over" : "Over closed or unavailable" });
      return;
    }
    res.status(201).json({ prediction });
  });

  router.get("/leaderboard", async (req, res) => {
    const matchId = req.query.matchId ?? DEMO_MATCH_ID;
    if (matchId !== DEMO_MATCH_ID) {
      res.status(404).json({ error: "Match not found" });
      return;
    }
    res.json({ leaderboard: await repo.leaderboard(matchId) });
  });
  return router;
}
