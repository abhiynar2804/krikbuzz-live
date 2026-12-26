import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";
import { createSimulator } from "../src/sim/simulator.js";
import { memoryBalls } from "./memoryBalls.js";
import { memoryUsers } from "./memoryUsers.js";

const { repo: balls } = memoryBalls();
const simulator = createSimulator(balls);
const server = createApp({ users: memoryUsers().repo, balls, simulator, jwtSecret: "x".repeat(32) }).listen(0);
let base = "";

before(async () => {
  if (!server.listening) await once(server, "listening");
  base = `http://localhost:${(server.address() as AddressInfo).port}/api/matches`;
});
after(() => {
  server.close();
});

async function get(path: string) {
  const res = await fetch(base + path);
  return { status: res.status, body: (await res.json()) as any };
}

test("balls endpoint returns exactly the balls after since", async () => {
  for (let i = 0; i < 5; i++) await simulator.bowl();
  const seqs = async (query: string) => (await get(`/demo/balls${query}`)).body.balls.map((b: any) => b.seq);
  assert.deepEqual(await seqs(""), [1, 2, 3, 4, 5]);
  assert.deepEqual(await seqs("?since=0"), [1, 2, 3, 4, 5]);
  assert.deepEqual(await seqs("?since=3"), [4, 5]);
  assert.deepEqual(await seqs("?since=5"), []);
});

test("balls endpoint rejects a bad since and an unknown match", async () => {
  for (const since of ["-1", "abc", "1.5", "", "99999999999999999999"]) {
    assert.equal((await get(`/demo/balls?since=${since}`)).status, 400, since);
  }
  assert.equal((await get("/other/balls")).status, 404);
});

test("match list carries the live score", async () => {
  const { body } = await get("");
  const [match] = body.matches;
  assert.equal(match.id, "demo");
  assert.equal(match.status, "live");
  assert.equal(match.lastSeq, 5);
  const all = (await get("/demo/balls")).body.balls;
  assert.equal(match.score.runs, all.reduce((sum: number, b: any) => sum + b.runsBat + b.extraRuns, 0));
});

test("history is read in pages and returned whole", async (t) => {
  const { repo } = memoryBalls();
  const delivery = {
    matchId: "demo", innings: 1, over: 1, ball: 1, striker: "a", nonStriker: "b", bowler: "c",
    runsBat: 0, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, dismissal: null, dismissed: null,
  };
  for (let i = 0; i < 2500; i++) await repo.insert(delivery);
  const limits: (number | undefined)[] = [];
  const balls = {
    ...repo,
    since: (matchId: string, seq: number, limit?: number) => (limits.push(limit), repo.since(matchId, seq, limit)),
  };
  const server = createApp({
    balls, users: memoryUsers().repo, simulator: createSimulator(balls), jwtSecret: "s".repeat(32),
  }).listen(0);
  t.after(() => server.close());
  await once(server, "listening");
  const url = `http://localhost:${(server.address() as AddressInfo).port}/api/matches/demo/balls?since=`;
  const all = await (await fetch(url + "0")).json();
  assert.deepEqual(all.balls.map((b: { seq: number }) => b.seq), Array.from({ length: 2500 }, (_, i) => i + 1));
  assert.deepEqual(limits, [1000, 1000, 1000]);
  assert.deepEqual(await (await fetch(url + "2500")).json(), { balls: [] });
});
