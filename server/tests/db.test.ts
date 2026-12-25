import assert from "node:assert/strict";
import { test } from "node:test";
import { createPool } from "../src/db/pool.js";
import { migrate } from "../src/db/schema.js";
import { seedAdmin } from "../src/db/seed.js";
import { pgBallRepo } from "../src/services/balls.js";
import { pgUserRepo } from "../src/services/users.js";
import { nextBall } from "../src/sim/nextBall.js";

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

test("balls are stored in order and read back by seq and innings", { skip: !url }, async () => {
  const pool = createPool(url!);
  try {
    await migrate(pool);
    const balls = pgBallRepo(pool);
    const matchId = `test${Date.now()}`;

    const first = await balls.insert(nextBall(matchId, [], () => 0.2));
    const second = await balls.insert(nextBall(matchId, [first], () => 0.2));
    assert.ok(second.seq > first.seq);
    assert.deepEqual(await balls.since(matchId, first.seq), [second]);
    await assert.rejects(balls.insert(nextBall(matchId, [first], () => 0.2)), /balls_one_legal/);

    const later = await balls.insert({ ...nextBall(matchId, [], () => 0.2), innings: 2 });
    assert.deepEqual(await balls.currentInnings(matchId), [later]);
  } finally {
    await pool.end();
  }
});
