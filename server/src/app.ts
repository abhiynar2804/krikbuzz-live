import { fileURLToPath } from "node:url";
import { askRouter, type Ask } from "./routes/ask.js";
import { predictionRouter } from "./routes/predictions.js";
import type { PredictionRepo } from "./services/predictions.js";
import { chatRouter, type ChatDeps } from "./routes/chat.js";
import { summaryRouter } from "./routes/summary.js";
import type { Summary } from "./ai/summary.js";
import express, { type ErrorRequestHandler } from "express";
import { authRouter } from "./routes/auth.js";
import { healthRouter } from "./routes/health.js";
import { matchesRouter, type MatchDeps } from "./routes/matches.js";

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // Body parsing errors carry a 4xx status, e.g. malformed JSON
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? "Internal server error" : "Invalid request" });
};

export type AppDeps = MatchDeps & { predictions?: PredictionRepo; chat?: ChatDeps; ask?: Ask; summary?: (matchId: string) => Promise<Summary | null> };

export function createApp(deps: AppDeps) {
  const { users, jwtSecret } = deps;
  const app = express();
  app.use(express.json({ limit: "10kb" }));
  app.use("/api/health", healthRouter);
  app.use("/api/auth", authRouter(users, jwtSecret));
  app.use("/api/matches", matchesRouter(deps));
  if (deps.ask) app.use("/api/matches", askRouter(deps.ask, jwtSecret));
  if (deps.summary) app.use("/api/matches", summaryRouter(deps.summary));
  if (deps.chat) {
    const router = chatRouter(deps.chat, jwtSecret);
    app.use("/api/matches", router);
  }
  if (deps.predictions) {
    const router = predictionRouter(deps.predictions, users, jwtSecret);
    app.use("/api/matches", router);
  }
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  app.use(express.static(fileURLToPath(new URL("../dist/client/", import.meta.url))));
  app.use(errorHandler);
  return app;
}