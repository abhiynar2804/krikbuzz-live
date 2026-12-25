// Usage: npm run smoke -- https://your-app.onrender.com
import { setTimeout as sleep } from "node:timers/promises";

const base = process.argv[2]?.replace(/\/+$/, "");
if (!base) {
  console.error("Usage: npm run smoke -- <url>");
  process.exit(1);
}

async function get(path: string): Promise<any> {
  // Generous timeout: a sleeping free instance takes about a minute to wake
  const res = await fetch(base + path, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${path} returned HTTP ${res.status}`);
  return res.json();
}

function check(label: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) process.exitCode = 1;
}

check("health is ok", (await get("/api/health")).status === "ok");

// Start from the latest seq so the whole history is never downloaded
const { lastSeq } = (await get("/api/matches")).matches[0];
await sleep(10_000);
const { balls } = await get(`/api/matches/demo/balls?since=${lastSeq}`);
check(`${balls.length} balls arrived in 10 seconds (expected 3 or more)`, balls.length >= 3);
