import assert from "node:assert/strict";
import { test } from "node:test";
import { computeScoreboard, type ScoringBall } from "../src/services/scoreboard.js";

const ball = (over: Partial<ScoringBall> = {}): ScoringBall => ({
  runsBat: 0,
  extraRuns: 0,
  isLegal: true,
  isWicket: false,
  ...over,
});

test("empty innings", () => {
  assert.deepEqual(computeScoreboard([]), { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 });
});

test("wides and no-balls add runs but not legal balls", () => {
  const score = computeScoreboard([
    ball({ runsBat: 4 }),
    ball({ extraRuns: 1, isLegal: false }),
    ball({ runsBat: 6, extraRuns: 1, isLegal: false }),
    ball({ extraRuns: 2 }),
    ball({ isWicket: true }),
  ]);
  assert.deepEqual(score, { runs: 14, wickets: 1, legalBalls: 3, overs: "0.3", runRate: 28 });
});

test("overs roll over after six legal balls", () => {
  const score = computeScoreboard(Array.from({ length: 7 }, () => ball({ runsBat: 1 })));
  assert.equal(score.overs, "1.1");
  assert.equal(score.runRate, 6);
});

test("run rate is rounded to two decimals, and is zero before a legal ball", () => {
  assert.equal(computeScoreboard([ball({ runsBat: 1 }), ball(), ball(), ball(), ball(), ball(), ball()]).runRate, 0.86);
  assert.equal(computeScoreboard([ball({ extraRuns: 1, isLegal: false })]).runRate, 0);
});
