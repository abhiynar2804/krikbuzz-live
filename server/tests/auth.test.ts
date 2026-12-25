import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { createSimulator } from "../src/sim/simulator.js";
import { memoryBalls } from "./memoryBalls.js";
import { memoryUsers } from "./memoryUsers.js";

const secret = "test-secret-".repeat(3);
const { repo, rows } = memoryUsers();
const { repo: balls } = memoryBalls();
const server = createApp({ users: repo, balls, simulator: createSimulator(balls), jwtSecret: secret }).listen(0);
let base = "";

before(async () => {
  if (!server.listening) await once(server, "listening");
  base = `http://localhost:${(server.address() as AddressInfo).port}/api`;
});
after(() => {
  server.close();
});

async function post(path: string, body?: unknown, token?: string) {
  const res = await fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: (await res.json()) as any };
}

const fan = { email: "Fan@Example.com", password: "password123", name: "Fan" };

test("signup creates a fan even if a role is sent, without leaking the hash", async () => {
  const res = await post("/auth/signup", { ...fan, role: "admin" });
  assert.equal(res.status, 201);
  assert.ok(res.body.token);
  assert.deepEqual(res.body.user, { id: 1, email: "fan@example.com", name: "Fan", role: "fan" });
});

test("signup rejects duplicates and bad input", async () => {
  assert.equal((await post("/auth/signup", fan)).status, 409);
  assert.equal((await post("/auth/signup", { ...fan, email: "nope" })).status, 400);
  assert.equal((await post("/auth/signup", { ...fan, password: "short" })).status, 400);
  assert.equal((await post("/auth/signup", { ...fan, name: " " })).status, 400);
});

test("login works, and fails the same way for a bad password or unknown email", async () => {
  const ok = await post("/auth/login", fan);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.passwordHash, undefined);
  const badPassword = await post("/auth/login", { ...fan, password: "wrong-password" });
  const unknown = await post("/auth/login", { ...fan, email: "who@example.com" });
  assert.equal(badPassword.status, 401);
  assert.deepEqual(unknown, badPassword);
});

test("admin route: 401 without a valid token, 403 for a fan, allowed for an admin", async () => {
  const path = "/matches/demo/simulate";
  const { body } = await post("/auth/login", fan);
  assert.equal((await post(path)).status, 401);
  assert.equal((await post(path, {}, jwt.sign({ sub: "1" }, "wrong-secret"))).status, 401);
  assert.equal((await post(path, {}, body.token)).status, 403);
  rows[0].role = "admin";
  assert.equal((await post(path, {}, body.token)).status, 201);
});
