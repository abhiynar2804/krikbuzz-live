// Reports what is ready. Never prints secret values.
import { execSync } from "node:child_process";
import pg from "pg";

let failed = false;

function report(ok: boolean, label: string) {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}`);
  if (!ok) failed = true;
}

const [major, minor] = process.versions.node.split(".").map(Number);
report(major > 22 || (major === 22 && minor >= 9), `Node ${process.versions.node} (need 22.9+)`);

try {
  report(true, execSync("git --version").toString().trim());
} catch {
  report(false, "Git is not installed");
}

for (const name of ["DATABASE_URL", "JWT_SECRET", "LLM_API_KEY", "ADMIN_EMAIL", "ADMIN_PASSWORD"]) {
  report(Boolean(process.env[name]), `${name} is set`);
}

if (process.env.DATABASE_URL) {
  try {
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    await client.query("select 1");
    await client.end();
    report(true, "Database connection");
  } catch (err) {
    report(false, `Database connection (${(err as { code?: string }).code ?? "no error code"})`);
  }
}

const key = process.env.LLM_API_KEY;
if (key) {
  // Groq keys start with "gsk_"; anything else is treated as a Gemini key
  const groq = key.startsWith("gsk_");
  const url = groq
    ? "https://api.groq.com/openai/v1/models"
    : "https://generativelanguage.googleapis.com/v1beta/models";
  const headers: Record<string, string> = groq
    ? { Authorization: `Bearer ${key}` }
    : { "x-goog-api-key": key };
  const name = groq ? "Groq" : "Gemini";
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    report(res.ok, `${name} key (HTTP ${res.status})`);
  } catch {
    report(false, `${name} key (could not reach the API)`);
  }
}

process.exitCode = failed ? 1 : 0;