import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";
import { createSimulator } from "../src/sim/simulator.js";
import { memoryBalls } from "./memoryBalls.js";
import { memoryUsers } from "./memoryUsers.js";

const { repo: balls } = memoryBalls();
const deps = { users: memoryUsers().repo, balls, simulator: createSimulator(balls), jwtSecret: "x".repeat(32) };
const server = createApp(deps).listen(0);
let base = "";

before(async () => {
  if (!server.listening) await once(server, "listening");
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
});

test("GET /api/health returns ok", async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "ok" });
});

test("unknown API route returns JSON 404", async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "Not found" });
});