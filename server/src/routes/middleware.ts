import type { RequestHandler } from "express";
import { verifyToken } from "../services/auth.js";
import type { UserRepo } from "../services/users.js";

export function requireAuth(jwtSecret: string): RequestHandler {
  return (req, res, next) => {
    const [scheme, token] = (req.headers.authorization ?? "").split(" ");
    const userId = scheme === "Bearer" && token ? verifyToken(token, jwtSecret) : null;
    if (userId === null) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    res.locals.userId = userId;
    next();
  };
}

/** Use after requireAuth. Reads the role from the database, not from the token. */
export function requireAdmin(users: UserRepo): RequestHandler {
  return async (_req, res, next) => {
    if ((await users.findRole(res.locals.userId)) !== "admin") {
      res.status(403).json({ error: "Admin access required" });
      return;
    }
    next();
  };
}
