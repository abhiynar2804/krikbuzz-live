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
