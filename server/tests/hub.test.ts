import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { createSimulator } from "../src/sim/simulator.js";
import { createHub } from "../src/ws/hub.js";
import { memoryBalls } from "./memoryBalls.js";

const { repo, rows } = memoryBalls();
// Lets a test hold a replay open after the database has been read
let gate: Promise<void> = Promise.resolve();
const hub = createHub({
  ...repo,
  async since(matchId, seq) {
    const snapshot = await repo.since(matchId, seq);
    await gate;
    return snapshot;
  },
});
const simulator = createSimulator(repo, undefined, hub.publishBall);
const server = createServer();
hub.attach(server);
let base = "";

before(async () => {
  server.listen(0);
  await once(server, "listening");
  base = `ws://localhost:${(server.address() as AddressInfo).port}`;
});
after(() => {
  hub.close();
  server.close();
});

async function open(query: string) {
  const socket = new WebSocket(`${base}/ws?${query}`);
  const messages: any[] = [];
  socket.on("message", (data) => messages.push(JSON.parse(data.toString())));
  await once(socket, "open");
  return { socket, messages, seqs: () => messages.map((m) => m.seq) };
}

const bowl = async (count: number) => {
  for (let i = 0; i < count; i++) await simulator.bowl();
};
const settle = () => sleep(50);
const seqsAfter = (seq: number) => rows.filter((b) => b.seq > seq).map((b) => b.seq);

test("every client gets each live ball as a ball message", async () => {
  const fans = await Promise.all([open("matchId=demo"), open("matchId=demo")]);
  await bowl(3);
  await settle();
  for (const fan of fans) {
    assert.deepEqual(fan.seqs(), [1, 2, 3]);
    assert.equal(fan.messages[0].type, "ball");
    fan.socket.close();
  }
});

test("a reconnecting client gets every missed ball in order, then live ones", async () => {
  await bowl(4);
  const fan = await open("matchId=demo&since=2");
  await settle();
  await bowl(2);
  await settle();
  assert.deepEqual(fan.seqs(), seqsAfter(2));
  fan.socket.close();
});

test("balls bowled during a slow replay are buffered and sent after it, once", async () => {
  let release = () => {};
  gate = new Promise((resolve) => (release = resolve));
  const fan = await open("matchId=demo&since=3");
  await settle();
  await bowl(3); // not in the snapshot already read
  await settle();
  assert.deepEqual(fan.seqs(), []);
  release();
  await settle();
  assert.deepEqual(fan.seqs(), seqsAfter(3));
  fan.socket.close();
});

test("a ball that was already replayed is not sent again when published", async () => {
  const fan = await open("matchId=demo&since=0");
  await settle();
  hub.publishBall(rows.at(-1)!);
  await settle();
  assert.deepEqual(fan.seqs(), seqsAfter(0));
  fan.socket.close();
});

test("bad connection requests are refused", async () => {
  for (const [path, status] of [
    ["/ws?matchId=other", 404],
    ["/ws", 404],
    ["/nope?matchId=demo", 404],
    ["/ws?matchId=demo&since=-1", 400],
    ["/ws?matchId=demo&since=abc", 400],
  ] as const) {
    const socket = new WebSocket(base + path);
    const [error] = await once(socket, "error");
    assert.match((error as Error).message, new RegExp(String(status)), path);
  }
});

test("closing the hub tells clients to reconnect", async () => {
  const fan = await open("matchId=demo");
  hub.close();
  const [code] = await once(fan.socket, "close");
  assert.equal(code, 1001);
});

test("a replay larger than the slow-client limit is still delivered in full", { timeout: 60000 }, async (t) => {
  const big = memoryBalls();
  const delivery = {
    matchId: "demo", innings: 1, over: 1, ball: 1, striker: "x".repeat(1024 * 1024), nonStriker: "b", bowler: "c",
    runsBat: 0, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, dismissal: null, dismissed: null,
  };
  for (let i = 0; i < 40; i++) await big.repo.insert(delivery);
  const bigHub = createHub(big.repo);
  const app = createServer();
  bigHub.attach(app);
  app.listen(0);
  await once(app, "listening");
  const socket = new WebSocket(`ws://localhost:${(app.address() as AddressInfo).port}/ws?matchId=demo&since=0`);
  t.after(() => { socket.terminate(); bigHub.close(); app.close(); });
  let received = 0;
  await new Promise<void>((resolve, reject) => {
    socket.on("message", () => { if (++received === 40) resolve(); });
    socket.on("close", () => reject(new Error(`closed after ${received} balls`)));
  });
});
