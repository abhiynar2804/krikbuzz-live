import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createAsker, isGrounded, refusal } from "../src/ai/ask.js";
import { createCommentator, isFaithful, templateLine } from "../src/ai/commentary.js";
import { numbersIn } from "../src/ai/numbers.js";
import { createSummariser } from "../src/ai/summary.js";
import { createApp } from "../src/app.js";
import { signToken } from "../src/services/auth.js";
import type { Ball } from "../src/services/balls.js";
import { createSimulator } from "../src/sim/simulator.js";
import { memoryBalls } from "./memoryBalls.js";
import { memoryUsers } from "./memoryUsers.js";

const delivery = {
  matchId: "demo", innings: 1, over: 1, ball: 1, striker: "A. Kale", nonStriker: "R. Menon", bowler: "C. Reddy",
  runsBat: 4, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, dismissal: null, dismissed: null,
};

async function seeded() {
  const { repo, rows } = memoryBalls();
  await repo.insert(delivery);
  await repo.insert({ ...delivery, ball: 2, runsBat: 6 });
  await repo.insert({ ...delivery, ball: 3, runsBat: 0, isWicket: true, dismissal: "bowled", dismissed: "A. Kale" });
  return { repo, rows };
}

/** A fake Gemini that always returns this JSON */
const model = (reply: object) => async () =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });

test("numbers are found as digits and as words", () => {
  assert.deepEqual(numbersIn("twenty-five off 12, a half-century and two sixes"), [25, 12, 50, 2]);
});

test("facts are computed from the stored balls", async () => {
  const { repo } = await seeded();
  const ask = createAsker({ balls: repo });
  assert.equal(await ask("demo", "Who is the top scorer?"), "The top scorer is A. Kale with 10 runs.");
  assert.match(await ask("demo", "what is the score?"), /10 for 1 wicket after 0\.3 overs/);
  assert.match(await ask("demo", "How many runs has Kale scored?"), /10 runs off 3 balls.*out bowled/);
});

test("questions the data cannot answer are refused without calling the model", async () => {
  const { repo } = await seeded();
  let calls = 0;
  const ask = createAsker({ balls: repo, apiKey: "test", request: async () => { calls++; throw new Error(); } });
  for (const question of ["Who will win the World Cup?", "How many runs did Kohli score?", "What is the weather?"]) {
    assert.equal(await ask("demo", question), refusal);
  }
  assert.equal(calls, 0);
});

test("an answer with an invented number or player is replaced by the computed fact", async () => {
  const { repo } = await seeded();
  const fact = "The top scorer is A. Kale with 10 runs.";
  for (const answer of ["A. Kale leads with 57 runs.", "A. Kale leads with fifty-seven runs.", "R. Menon leads with 10 runs."]) {
    const ask = createAsker({ balls: repo, apiKey: "test", request: model({ answerable: true, answer }) });
    assert.equal(await ask("demo", "Who is the top scorer?"), fact);
  }
  const good = "A. Kale is leading the way with 10 runs.";
  const ask = createAsker({ balls: repo, apiKey: "test", request: model({ answerable: true, answer: good }) });
  assert.equal(await ask("demo", "Who is the top scorer?"), good);
  assert.equal(isGrounded("Kale has 11", fact), false);
});

test("commentary that contradicts the ball falls back to the template", async () => {
  const { repo, rows } = await seeded();
  const sent: string[] = [];
  const comment = createCommentator({
    balls: repo, apiKey: "test", watchers: () => 1,
    publish: (_match, _seq, line) => sent.push(line),
    request: model({ line: "OUT! What a wicket!" }),
  });
  await comment(rows[0]!);
  assert.equal(sent[0], templateLine(rows[0]!));
  assert.equal(rows[0]!.commentary, sent[0]);
  assert.equal(isFaithful("Cracked away for four!", rows[0]!), true);
  assert.equal(isFaithful("That takes him to 50!", rows[0]!), false);
});

test("the model is not called without viewers, beyond the budget or after a 429", async () => {
  const { repo, rows } = await seeded();
  let calls = 0;
  let viewers = 0;
  let time = 0;
  let status = 200;
  const comment = createCommentator({
    balls: repo, apiKey: "test", perMinute: 2, watchers: () => viewers, now: () => time, publish: () => {},
    request: async () => {
      calls++;
      return status === 200 ? model({ line: "Cracked away!" })() : new Response(null, { status });
    },
  });
  const ball = rows[0] as Ball;
  await comment(ball);
  assert.equal(calls, 0);
  viewers = 1;
  for (let i = 0; i < 3; i++) await comment(ball);
  assert.equal(calls, 2);
  time = 60_000;
  status = 429;
  await comment(ball);
  time = 120_000;
  await comment(ball);
  assert.equal(calls, 3);
});

test("POST /ask needs a token and a question", async (t) => {
  const { repo } = await seeded();
  const jwtSecret = "s".repeat(32);
  const server = createApp({
    ask: createAsker({ balls: repo }), users: memoryUsers().repo, balls: repo, simulator: createSimulator(repo), jwtSecret,
  }).listen(0);
  t.after(() => server.close());
  await once(server, "listening");
  const url = `http://localhost:${(server.address() as AddressInfo).port}/api/matches/demo/ask`;
  const post = (body: object, auth = true) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(auth && { Authorization: "Bearer " + signToken(1, jwtSecret) }) },
    body: JSON.stringify(body),
  });
  assert.equal((await post({ question: "score?" }, false)).status, 401);
  assert.equal((await post({})).status, 400);
  const reply = await post({ question: "Who is the top scorer?" });
  assert.equal(reply.status, 200);
  assert.match((await reply.json()).answer, /A\. Kale with 10 runs/);
});

test("the innings summary is computed once and rejects invented numbers", async () => {
  const { repo } = await seeded();
  await repo.insert({ ...delivery, innings: 2 });
  let calls = 0;
  const summary = createSummariser({
    balls: repo, apiKey: "test",
    request: async () => { calls++; return model({ summary: "A huge 250 was posted." })(); },
  });
  const [first, second] = [await summary("demo"), await summary("demo")];
  assert.equal(first!.summary, "Pune Panthers made 10 for 1 in 0.3 overs.");
  assert.equal(first!.highlights.length, 3);
  assert.equal(second, first);
  assert.equal(calls, 1);
});
