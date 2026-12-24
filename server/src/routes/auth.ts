import { Router } from "express";
import { dummyHash, hashPassword, parseCredentials, parseSignup, signToken, verifyPassword } from "../services/auth.js";
import type { UserRepo } from "../services/users.js";

export function authRouter(users: UserRepo, jwtSecret: string): Router {
  const router = Router();

  router.post("/signup", async (req, res) => {
    const input = parseSignup(req.body);
    if (!input.ok) {
      res.status(400).json({ error: input.error });
      return;
    }
    const { email, password, name } = input.value;
    const user = await users.createFan(email, await hashPassword(password), name);
    if (!user) {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }
    res.status(201).json({ token: signToken(user.id, jwtSecret), user });
  });

  router.post("/login", async (req, res) => {
    const input = parseCredentials(req.body);
    if (!input.ok) {
      res.status(400).json({ error: input.error });
      return;
    }
    const found = await users.findByEmail(input.value.email);
    const matches = await verifyPassword(input.value.password, found?.passwordHash ?? dummyHash);
    if (!found || !matches) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }
    const { passwordHash: _, ...user } = found;
    res.json({ token: signToken(user.id, jwtSecret), user });
  });

  return router;
}
