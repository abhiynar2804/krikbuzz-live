export interface ScoringBall {
  runsBat: number;
  extraRuns: number;
  isLegal: boolean;
  isWicket: boolean;
}

export interface Scoreboard {
  runs: number;
  wickets: number;
  legalBalls: number;
  /** Cricket notation: "3.4" is three overs and four legal balls */
  overs: string;
  runRate: number;
}

/** Scores one innings. Wides and no-balls add runs but do not advance the over. */
export function computeScoreboard(balls: readonly ScoringBall[]): Scoreboard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  for (const ball of balls) {
    runs += ball.runsBat + ball.extraRuns;
    if (ball.isWicket) wickets++;
    if (ball.isLegal) legalBalls++;
  }
  return {
    runs,
    wickets,
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Math.round((runs * 600) / legalBalls) / 100 : 0,
  };
}
