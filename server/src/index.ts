import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { migrate } from "./db/schema.js";
import { seedAdmin } from "./db/seed.js";
import { pgBallRepo } from "./services/balls.js";
import { pgUserRepo } from "./services/users.js";
import { createSimulator } from "./sim/simulator.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);

// Finish the schema and admin seed before accepting requests
await migrate(pool);
await seedAdmin(pool, config.adminEmail, config.adminPassword);

const balls = pgBallRepo(pool);
const simulator = createSimulator(balls);

const server = createApp({ users: pgUserRepo(pool), balls, simulator, jwtSecret: config.jwtSecret }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Server listening on http://localhost:${config.port}`);
  simulator.start();
});

// Sent on redeploy: stop bowling so the old and new instances do not both write
process.once("SIGTERM", () => {
  simulator.stop();
  server.close(() => void pool.end().then(() => process.exit(0)));
  // Do not wait forever for open connections
  setTimeout(() => process.exit(0), 5_000).unref();
});
