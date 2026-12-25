import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import pg from "pg";
import { WebSocket } from "ws";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/schema.js";
import { signToken } from "../src/services/auth.js";
import { pgBallRepo } from "../src/services/balls.js";
import { buckets, pgPredictionRepo, pointsFor } from "../src/services/predictions.js";
import { pgUserRepo } from "../src/services/users.js";
import { nextBall } from "../src/sim/nextBall.js";
import { createSimulator } from "../src/sim/simulator.js";
import { createHub } from "../src/ws/hub.js";

test("bucket edges award 10 exact, 3 adjacent and 0 two away", () => {
  for (const runs of [0, 5, 6, 10, 11, 36]) {
    assert.deepEqual(buckets.map(b => pointsFor(b, runs)),
      runs <= 5 ? [10, 3, 0] : runs <= 10 ? [3, 10, 3] : [0, 3, 10]);
  }
});

const url = process.env.TEST_DATABASE_URL;
async function database(t: TestContext) {
  const schema = "picks_" + Date.now();
  const pool = new pg.Pool({ connectionString: url, options: "-c search_path=" + schema });
  await pool.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    await pool.query("DROP SCHEMA " + schema + " CASCADE");
    await pool.end();
  });
  await migrate(pool);
  return pool;
}

test("fan picks close on the first extra and settle once on the sixth legal delivery", {
  skip: !url, timeout: 15000,
}, async t => {
  const pool = await database(t);
  const users = pgUserRepo(pool);
  const predictions = pgPredictionRepo(pool);
  const balls = pgBallRepo(pool, (id, board) => hub.publishLeaderboard(id, board));
  const hub = createHub(balls);
  const jwtSecret = "s".repeat(32);
  const server = createApp({ users, predictions, balls, jwtSecret, simulator: createSimulator(balls) }).listen(0);
  hub.attach(server);
  await once(server, "listening");
  const base = "localhost:" + (server.address() as AddressInfo).port;
  const socket = new WebSocket("ws://" + base + "/ws?matchId=demo");
  t.after(() => { socket.terminate(); hub.close(); server.close(); });
  await once(socket, "open");
  const fans = await Promise.all(["Ali", "Sam", "Kim", "Lee"].map(async name =>
    (await users.createFan(name.toLowerCase() + "@example.org", "hash", name))!));
  const post = (i: number, bucket: string, innings = 1, over = 1) => fetch("http://" + base + "/api/matches/demo/predictions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: i < 0 ? "" : "Bearer " + signToken(fans[i].id, jwtSecret) },
    body: JSON.stringify({ innings, over, bucket }),
  });
  assert.equal((await post(-1, "0-5")).status, 401);
  assert.equal((await post(0, "6+")).status, 400);
  assert.equal((await fetch("http://" + base + "/api/matches/unknown/leaderboard")).status, 404);
  assert.equal((await post(0, "11+", 1, 2)).status, 409);
  const attempts = await Promise.all([post(0, "11+"), post(0, "11+")]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 409]);
  assert.match((await attempts.find(r => r.status === 409)!.json()).error, /already/i);
  assert.equal((await post(1, "6-10")).status, 201);
  assert.equal((await post(2, "0-5")).status, 201);
  const dot = nextBall("demo", [], () => 0.2);
  await balls.insert({ ...dot, isLegal: false, extraType: "wide", extraRuns: 1 });
  assert.equal((await post(3, "11+")).status, 409);
  for (let ball = 1; ball <= 5; ball++) await balls.insert({ ...dot, ball, runsBat: 1 });
  await balls.insert({ ...dot, ball: 6, isLegal: false, extraType: "noball", extraRuns: 1 });
  assert.deepEqual(await predictions.leaderboard("demo"), []);
  const message = once(socket, "message");
  const last = { ...dot, ball: 6, runsBat: 4 };
  await balls.insert(last);
  const board = await (await fetch("http://" + base + "/api/matches/demo/leaderboard")).json();
  assert.deepEqual(board.leaderboard.map((r: { points: number }) => r.points), [10, 3, 0]);
  assert.deepEqual(JSON.parse((await message)[0].toString()), { type: "leaderboard", matchId: "demo", ...board });
  await assert.rejects(balls.insert(last), /balls_one_legal/);
  assert.deepEqual(await predictions.leaderboard("demo"), board.leaderboard);
  assert.equal((await post(0, "11+", 2)).status, 409);
  assert.equal((await post(0, "11+", 1, 3)).status, 409);
  assert.equal((await post(0, "11+", 1, 2)).status, 201);
  await pool.query("UPDATE users SET role = 'admin' WHERE id = $1", [fans[3].id]);
  assert.equal((await post(3, "11+", 2)).status, 403);
});

test("only the next over is open, rolling to innings 2 on the first delivery of over 20", { skip: !url }, async t => {
  const pool = await database(t);
  const user = await pgUserRepo(pool).createFan("a@example.org", "hash", "A");
  const repo = pgPredictionRepo(pool);
  const balls = pgBallRepo(pool);
  const pick = (innings: number, over: number) =>
    repo.submit(user!.id, { matchId: "demo", innings, over, bucket: "0-5" });
  const dot = nextBall("demo", [], () => 0.2);
  await balls.insert({ ...dot, over: 19 });
  assert.equal(await pick(2, 1), "closed");
  assert.equal(await pick(1, 20), "accepted");
  await balls.insert({ ...dot, over: 20, isLegal: false, extraType: "wide", extraRuns: 1 });
  assert.equal(await pick(1, 20), "closed");
  assert.equal(await pick(2, 2), "closed");
  assert.equal(await pick(2, 1), "accepted");
});

test("the tenth wicket settles a partial over with extras and opens the next innings", { skip: !url }, async t => {
  const pool = await database(t);
  const fan = await pgUserRepo(pool).createFan("a@example.org", "hash", "A");
  const repo = pgPredictionRepo(pool);
  const updates: number[] = [];
  const balls = pgBallRepo(pool, (_, board) => updates.push(board[0].points));
  const pick = (innings: number, over: number) =>
    repo.submit(fan!.id, { matchId: "demo", innings, over, bucket: "6-10" });
  const wicket = { ...nextBall("demo", [], () => 0.2), isWicket: true };
  for (let ball = 1; ball <= 6; ball++) await balls.insert({ ...wicket, ball });
  assert.equal(await pick(1, 2), "accepted");
  for (let ball = 1; ball <= 3; ball++) await balls.insert({ ...wicket, over: 2, ball, runsBat: 1 });
  assert.equal(await pick(2, 1), "closed");
  assert.deepEqual(await repo.leaderboard("demo"), []);
  await balls.insert({ ...wicket, over: 2, ball: 4, isLegal: false, extraType: "noball",
    runsBat: 2, extraRuns: 1, dismissal: "run out" });
  assert.deepEqual(updates, [10]);
  assert.equal((await repo.leaderboard("demo"))[0].points, 10);
  assert.equal(await pick(1, 3), "closed");
  assert.equal(await pick(2, 1), "accepted");
});
