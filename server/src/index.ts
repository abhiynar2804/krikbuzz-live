import { createAsker } from "./ai/ask.js";
import { createCommentator } from "./ai/commentary.js";
import { createSummariser } from "./ai/summary.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { migrate } from "./db/schema.js";
import { seedAdmin } from "./db/seed.js";
import { pgChatRepo } from "./services/chat.js";
import { createModerator } from "./services/moderation.js";
import { pgBallRepo } from "./services/balls.js";
import { pgPredictionRepo } from "./services/predictions.js";
import { pgUserRepo } from "./services/users.js";
import { createSimulator } from "./sim/simulator.js";
import { createHub } from "./ws/hub.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);

// Finish the schema and admin seed before accepting requests
await migrate(pool);
await seedAdmin(pool, config.adminEmail, config.adminPassword);

const predictions = pgPredictionRepo(pool);
const balls = pgBallRepo(pool, (id, leaders) => hub.publishLeaderboard(id, leaders));
const hub = createHub(balls);
const comment = createCommentator({
  balls,
  publish: hub.publishCommentary,
  watchers: hub.watchers,
  apiKey: config.llmApiKey,
});
// The ball goes out first; commentary follows without being awaited
const simulator = createSimulator(balls, undefined, (ball) => {
  hub.publishBall(ball);
  void comment(ball);
});

const chat = {
  repo: pgChatRepo(pool),
  isAbusive: createModerator(config.llmApiKey),
  publish: hub.publishChat,
};

const server = createApp({ summary: createSummariser({ balls, apiKey: config.llmApiKey }), ask: createAsker({ balls, apiKey: config.llmApiKey }), chat, predictions, users: pgUserRepo(pool), balls, simulator, jwtSecret: config.jwtSecret }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Server listening on http://localhost:${config.port}`);
  simulator.start();
});

hub.attach(server);

// Sent on redeploy: stop bowling so the old and new instances do not both write
process.once("SIGTERM", () => {
  simulator.stop();
  // Clients reconnect to the new instance and replay from their last seq
  hub.close();
  server.close(() => void pool.end().then(() => process.exit(0)));
  // Do not wait forever for open connections
  setTimeout(() => process.exit(0), 5_000).unref();
});
