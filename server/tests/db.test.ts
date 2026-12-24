import assert from "node:assert/strict";
import { test } from "node:test";
import { createPool } from "../src/db/pool.js";
import { migrate } from "../src/db/schema.js";
import { seedAdmin } from "../src/db/seed.js";
import { pgUserRepo } from "../src/services/users.js";

// Runs only against a throwaway database, never DATABASE_URL
const url = process.env.TEST_DATABASE_URL;

test("schema is repeatable and the admin seed never promotes a fan", { skip: !url }, async () => {
  const pool = createPool(url!);
  try {
    await migrate(pool);
    await migrate(pool);
    const users = pgUserRepo(pool);
    const stamp = Date.now();

    await seedAdmin(pool, `admin${stamp}@example.com`, "password123");
    await seedAdmin(pool, `admin${stamp}@example.com`, "password456");
    assert.equal((await users.findByEmail(`admin${stamp}@example.com`))?.role, "admin");

    const fan = await users.createFan(`fan${stamp}@example.com`, "hash", "Fan");
    assert.equal(await users.createFan(`fan${stamp}@example.com`, "hash", "Fan"), null);
    await seedAdmin(pool, `fan${stamp}@example.com`, "password123");
    assert.equal(await users.findRole(fan!.id), "fan");
  } finally {
    await pool.end();
  }
});
