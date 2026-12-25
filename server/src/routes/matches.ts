import { Router, type RequestHandler } from "express";
import type { BallRepo } from "../services/balls.js";
import { computeScoreboard } from "../services/scoreboard.js";
import type { UserRepo } from "../services/users.js";
import { DEMO_MATCH_ID, type Simulator } from "../sim/simulator.js";
import { sidesFor } from "../sim/teams.js";
import { requireAdmin, requireAuth } from "./middleware.js";

export interface MatchDeps {
  users: UserRepo;
  balls: BallRepo;
  simulator: Simulator;
  jwtSecret: string;
}

const requireMatch: RequestHandler = (req, res, next) => {
  if (req.params.id !== DEMO_MATCH_ID) {
    res.status(404).json({ error: "Match not found" });
    return;
  }
  next();
};

export function matchesRouter({ users, balls, simulator, jwtSecret }: MatchDeps): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const current = await balls.currentInnings(DEMO_MATCH_ID);
    const last = current.at(-1);
    const innings = last?.innings ?? 1;
    const { batting, bowling } = sidesFor(innings);
    res.json({
      matches: [
        {
          id: DEMO_MATCH_ID,
          name: `${sidesFor(1).batting.name} vs ${sidesFor(1).bowling.name}`,
          status: "live",
          innings,
          battingTeam: batting.name,
          bowlingTeam: bowling.name,
          score: computeScoreboard(current),
          lastSeq: last?.seq ?? 0,
        },
      ],
    });
  });

  router.get("/:id/balls", requireMatch, async (req, res) => {
    const raw = req.query.since ?? "0";
    const since = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(since)) {
      res.status(400).json({ error: "since must be a non-negative integer" });
      return;
    }
    res.json({ balls: await balls.since(DEMO_MATCH_ID, since) });
  });

  // Bowls one extra ball on demand
  router.post("/:id/simulate", requireAuth(jwtSecret), requireAdmin(users), requireMatch, async (_req, res) => {
    res.status(201).json({ ball: await simulator.bowl() });
  });

  return router;
}
