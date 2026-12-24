import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { migrate } from "./db/schema.js";
import { seedAdmin } from "./db/seed.js";
import { pgUserRepo } from "./services/users.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);

// Finish the schema and admin seed before accepting requests
await migrate(pool);
await seedAdmin(pool, config.adminEmail, config.adminPassword);

createApp({ users: pgUserRepo(pool), jwtSecret: config.jwtSecret }).listen(config.port, (error) => {
  if (error) throw error;
  console.log(`Server listening on http://localhost:${config.port}`);
});
