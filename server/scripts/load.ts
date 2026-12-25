// Usage: npm run load -- <url> [clients]
// Opens many WebSocket clients, drops one, reconnects it, and compares everyone with the database.
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";

const base = process.argv[2]?.replace(/\/+$/, "");
const count = Number(process.argv[3] ?? 50);
if (!base || !Number.isInteger(count) || count < 2) {
  console.error("Usage: npm run load -- <url> [clients, at least 2]");
  process.exit(1);
}

async function get(path: string): Promise<any> {
  const res = await fetch(base + path, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${path} returned HTTP ${res.status}`);
  return res.json();
}

interface Fan {
  socket?: WebSocket;
  /** Ball seqs in the order received, across reconnects */
  seqs: number[];
  times: Map<number, number>;
  drops: number;
}

function connect(fan: Fan, since: number): Promise<void> {
  const url = `${base!.replace(/^http/, "ws")}/ws?matchId=demo&since=${since}`;
  const socket = new WebSocket(url, { handshakeTimeout: 30_000 });
  fan.socket = socket;
  socket.on("message", (data) => {
    const message = JSON.parse(data.toString());
    if (message.type !== "ball") return;
    fan.seqs.push(message.seq);
    fan.times.set(message.seq, performance.now());
  });
  socket.on("close", (code) => {
    // 1005 is our own deliberate close
    if (code !== 1005) fan.drops++;
  });
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve());
    socket.once("error", reject);
  });
}

function check(label: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) process.exitCode = 1;
}

const start: number = (await get("/api/matches")).matches[0].lastSeq;
const fans: Fan[] = Array.from({ length: count }, () => ({ seqs: [], times: new Map(), drops: 0 }));
await Promise.all(fans.map((fan) => connect(fan, start)));
const allOpen = performance.now();
console.log(`${count} clients connected, watching for about 30 seconds...`);

await sleep(8_000);
const dropped = fans[0]!;
dropped.socket!.close();
await sleep(10_000);
await connect(dropped, dropped.seqs.at(-1) ?? start);
await sleep(10_000);

const truth: number[] = (await get(`/api/matches/demo/balls?since=${start}`)).balls.map((b: any) => b.seq);
const cutoff = truth.at(-1) ?? start;
await sleep(2_000);

const expected = truth.join();
const exact = (fan: Fan) => fan.seqs.filter((seq) => seq <= cutoff).join() === expected;

// Gap between the first and last client receiving the same live ball
let worst = 0;
let measured = 0;
for (const seq of truth) {
  const times = fans.slice(1).flatMap((fan) => fan.times.get(seq) ?? []);
  if (!times.length || Math.min(...times) < allOpen) continue;
  measured++;
  worst = Math.max(worst, Math.max(...times) - Math.min(...times));
}

check(`${truth.length} balls bowled (expected 8 or more)`, truth.length >= 8);
check("every client got every ball once, in order", fans.slice(1).every(exact));
check("reconnected client replayed the missed balls with no gaps or duplicates", exact(dropped));
check("no client was disconnected by the server", fans.every((fan) => fan.drops === 0));
check(`slowest client was ${Math.round(worst)} ms behind the fastest, over ${measured} balls (limit 1000)`,
  measured > 0 && worst < 1000);
for (const fan of fans) fan.socket?.close();
