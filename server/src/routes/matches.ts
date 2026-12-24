import { Router } from "express";
import type { UserRepo } from "../services/users.js";
import { requireAdmin, requireAuth } from "./middleware.js";

export function matchesRouter(users: UserRepo, jwtSecret: string): Router {
  const router = Router();

  // Access control is final; the simulator itself arrives in the next phase
  router.post("/:id/simulate", requireAuth(jwtSecret), requireAdmin(users), (_req, res) => {
    res.status(501).json({ error: "Simulator not implemented yet" });
  });

  return router;
}
