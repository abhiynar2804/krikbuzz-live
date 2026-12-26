import { once } from "node:events";
import { Router, type RequestHandler, type Response } from "express";
import { pagesSince, type BallRepo } from "../services/balls.js";
import { computeScoreboard } from "../services/scoreboard.js";
import { parseSeq } from "../services/seq.js";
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

/** Waits until the client can take more, or has gone */
async function write(res: Response, chunk: string) {
  if (res.destroyed || res.write(chunk)) return;
  const done = new AbortController();
  await Promise.race([
    once(res, "drain", { signal: done.signal }),
    once(res, "close", { signal: done.signal }),
  ]).finally(() => done.abort());
}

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
    const since = parseSeq(req.query.since ?? "0");
    if (since === null) {
      res.status(400).json({ error: "since must be a non-negative integer" });
      return;
    }
    // Written page by page as { "balls": [...] }
    let separator = "";
    try {
      for await (const page of pagesSince(balls, DEMO_MATCH_ID, since)) {
        if (res.destroyed) return;
        if (!res.headersSent) res.type("json").write('{"balls":[');
        await write(res, separator + JSON.stringify(page).slice(1, -1));
        separator = ",";
      }
    } catch (error) {
      // Part of the body is out: cut the connection so it is not read as complete
      if (res.headersSent) res.destroy();
      throw error;
    }
    if (!res.headersSent) res.json({ balls: [] });
    else res.end("]}");
  });

  // Bowls one extra ball on demand
  router.post("/:id/simulate", requireAuth(jwtSecret), requireAdmin(users), requireMatch, async (_req, res) => {
    res.status(201).json({ ball: await simulator.bowl() });
  });

  return router;
}
