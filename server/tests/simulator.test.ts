import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { NewBall } from "../src/services/balls.js";
import { computeScoreboard } from "../src/services/scoreboard.js";
import { inningsOver, nextBall } from "../src/sim/nextBall.js";
import { createSimulator } from "../src/sim/simulator.js";
import { sidesFor } from "../src/sim/teams.js";
import { memoryBalls } from "./memoryBalls.js";

// Repeatable pseudo-random numbers
function seeded(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

test("many innings follow T20 rules", () => {
  const random = seeded(42);
  let current: NewBall[] = [];
  let completed = 0;
  while (completed < 200) {
    const ball = nextBall("demo", current, random);
    if (ball.innings !== current.at(-1)?.innings) current = [];

    const { batting } = sidesFor(ball.innings);
    const out = new Set(current.map((b) => b.dismissed));
    assert.notEqual(ball.striker, ball.nonStriker);
    for (const name of [ball.striker, ball.nonStriker]) {
      assert.ok(batting.players.includes(name) && !out.has(name), `${name} cannot be batting`);
    }
    assert.equal(ball.isLegal, ball.extraType !== "wide" && ball.extraType !== "noball");
    assert.ok(ball.over >= 1 && ball.over <= 20 && ball.ball >= 1 && ball.ball <= 6);

    current.push(ball);
    if (inningsOver(current)) {
      const score = computeScoreboard(current);
      assert.ok(score.legalBalls === 120 || score.wickets === 10);
      completed++;
    }
  }
});

test("strike changes on odd runs and again at the end of an over", () => {
  const dot = () => 0.2;
  const first = nextBall("demo", [], dot);
  const afterSingle = nextBall("demo", [{ ...first, runsBat: 1 }], dot);
  assert.equal(afterSingle.striker, first.nonStriker);

  const over = [first];
  while (over.length < 6) over.push(nextBall("demo", over, dot));
  const next = nextBall("demo", over, dot);
  assert.equal(next.over, 2);
  assert.equal(next.striker, first.nonStriker);
  assert.notEqual(next.bowler, first.bowler);
});

test("a new innings starts after 20 overs, including after a restart", async () => {
  const { repo, rows } = memoryBalls();
  const simulator = createSimulator(repo);
  while (!rows.length || !inningsOver(rows)) await simulator.bowl();
  const next = await createSimulator(repo).bowl();
  assert.deepEqual([next.innings, next.over, next.ball], [2, 1, 1]);
});

test("concurrent calls never bowl the same legal ball twice", async () => {
  const { repo, rows } = memoryBalls();
  const simulator = createSimulator(repo);
  await Promise.all(Array.from({ length: 30 }, () => simulator.bowl()));
  const legalBalls = rows.filter((b) => b.isLegal).map((b) => `${b.innings}.${b.over}.${b.ball}`);
  assert.equal(new Set(legalBalls).size, legalBalls.length);
});

test("start keeps bowling until stopped, even after a database error", async (t) => {
  t.mock.method(console, "error", () => {});
  const { repo, rows } = memoryBalls();
  let failures = 1;
  const simulator = createSimulator(
    { ...repo, insert: (b) => (failures-- > 0 ? Promise.reject(new Error("down")) : repo.insert(b)) },
    5,
  );
  simulator.start();
  await sleep(100);
  simulator.stop();
  await sleep(20);
  const count = rows.length;
  assert.ok(count > 2);
  await sleep(30);
  assert.equal(rows.length, count);
});
