import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { WebSocket } from "ws";
import { createApp } from "../src/app.js";
import { signToken } from "../src/services/auth.js";
import { chatLimiter, type ChatMessage } from "../src/services/chat.js";
import { createModerator } from "../src/services/moderation.js";
import { createSimulator } from "../src/sim/simulator.js";
import { createHub } from "../src/ws/hub.js";
import { memoryBalls } from "./memoryBalls.js";
import { memoryUsers } from "./memoryUsers.js";

test("rolling window expires individual attempts at ten seconds", () => {
  let time = 0;
  const reserve = chatLimiter(() => time);
  for (; time < 5000; time += 1000) assert.equal(reserve(1), 0);
  assert.equal(reserve(1), 5);
  assert.equal(reserve(2), 0);
  time = 9999;
  assert.equal(reserve(1), 1);
  time++;
  assert.equal(reserve(1), 0);
  assert.equal(reserve(1), 1);
});

test("missing key, network errors, upstream errors and malformed verdicts use the blocklist", async () => {
  for (const check of [
    createModerator(),
    createModerator("test", async () => { throw new Error("timeout"); }),
    createModerator("test", async () => new Response(null, { status: 503 })),
    createModerator("test", async () => Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] })),
  ]) {
    assert.equal(await check("You IDIOT!"), true);
    assert.equal(await check("Classic innings!"), false);
  }
});

test("chat rejects abuse and a sixth concurrent send before persistence or broadcast", { timeout: 10000 }, async t => {
  const { repo: balls } = memoryBalls();
  const hub = createHub(balls);
  const jwtSecret = "s".repeat(32);
  const messages: ChatMessage[] = [];
  let calls = 0;
  const chat = {
    repo: {
      recent: async () => messages,
      async insert(matchId: string, userId: number, text: string) {
        const message = { matchId, name: "Fan " + userId, text, id: messages.length + 1, createdAt: new Date().toISOString() };
        messages.push(message);
        return message;
      },
    },
    isAbusive: createModerator("test", async (_, init) => {
      calls++;
      const text = JSON.parse(String(init?.body)).contents[0].parts[0].text;
      if (text === "idiot") return new Response(null, { status: 503 });
      const content = JSON.stringify({ abusive: text === "threat" });
      return Response.json({ candidates: [{ content: { parts: [{ text: content }] } }] });
    }),
    publish: hub.publishChat,
  };
  const server = createApp({ chat, users: memoryUsers().repo, balls, simulator: createSimulator(balls), jwtSecret }).listen(0);
  hub.attach(server);
  await once(server, "listening");
  const base = "localhost:" + (server.address() as AddressInfo).port;
  const socket = new WebSocket("ws://" + base + "/ws?matchId=demo&since=0");
  t.after(() => { socket.terminate(); hub.close(); server.close(); });
  await once(socket, "open");
  const events: unknown[] = [];
  socket.on("message", data => events.push(JSON.parse(data.toString())));
  const post = (user: number, text: string, path = "/api/matches/demo/chat") => fetch("http://" + base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: user ? "Bearer " + signToken(user, jwtSecret) : "" },
    body: JSON.stringify({ text }),
  });
  assert.equal((await post(1, "Hello", "/api/matches/unknown/chat")).status, 404);
  assert.equal((await fetch("http://" + base + "/api/matches/unknown/chat")).status, 404);
  assert.equal((await post(1, "Hello", "/api/chat")).status, 404);
  assert.equal((await post(0, "Hello")).status, 401);
  assert.equal((await post(1, "  ")).status, 400);
  assert.equal((await post(2, "threat")).status, 422);
  assert.equal((await post(2, "idiot")).status, 422);
  const replies = await Promise.all(Array.from({ length: 6 }, (_, i) => post(1, "shot " + i)));
  assert.deepEqual(replies.map(r => r.status).sort(), [201, 201, 201, 201, 201, 429]);
  assert.ok(Number(replies.find(r => r.status === 429)!.headers.get("retry-after")) > 0);
  assert.equal(calls, 7);
  assert.equal((await post(2, "Nice six!")).status, 201);
  const history = await (await fetch("http://" + base + "/api/matches/demo/chat")).json();
  assert.equal(history.messages.length, 6);
  const ball = await createSimulator(balls).bowl();
  hub.publishBall(ball);
  while (events.length < 7) await once(socket, "message");
  assert.deepEqual(events, [...history.messages.map((m: ChatMessage) => ({ type: "chat", ...m })), { type: "ball", ...ball }]);
});

test("Gemini receives the chat text and API key and returns a structured verdict", async () => {
  const check = createModerator("test-key", async (url, init) => {
    assert.match(String(url), /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-.*:generateContent$/);
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "test-key");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.contents[0].parts[0].text, "sample");
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"abusive":true}' }] } }] });
  });
  assert.equal(await check("sample"), true);
});
