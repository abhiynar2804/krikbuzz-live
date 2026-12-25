import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveMatch } from "../src/client/live.js";
import { computeScoreboard } from "../src/services/scoreboard.js";
import { nextBall } from "../src/sim/nextBall.js";

function fixture(lastSeq: number) {
  const ball = { ...nextBall("demo", [], () => 0.5), runsBat: 2, seq: lastSeq, commentary: null, createdAt: "" };
  const score = computeScoreboard([ball]);
  const state = new LiveMatch({ id: "demo", battingTeam: "A", bowlingTeam: "B", innings: 1, lastSeq, score });
  return { state, ball };
}

test("partial replay resumes at the last received seq without re-scoring history", () => {
  const { state, ball } = fixture(102);
  assert.equal(state.since, 72);
  assert.equal(state.accept({ ...ball, seq: 80 }), true);
  assert.equal(state.since, 80);
  assert.equal(state.accept(ball), true);
  assert.equal(state.accept(ball), false);
  assert.equal(state.match.score.runs, 2);
  const wide = { ...ball, seq: 109, runsBat: 0, extraRuns: 1, isLegal: false };
  assert.equal(state.accept(wide), true);
  assert.equal(state.since, 109);
  assert.deepEqual(state.match.score, computeScoreboard([ball, wide]));
});

test("early replay is clamped and a new innings swaps sides and resets scores", () => {
  const { state, ball } = fixture(8);
  assert.equal(state.since, 0);
  const wicket = { ...ball, innings: 2, seq: 15, isWicket: true, runsBat: 0 };
  state.accept(wicket);
  assert.equal(state.match.battingTeam, "B");
  assert.deepEqual(state.match.score, computeScoreboard([wicket]));
});
