import type { Ball } from "./balls.js";
import { computeScoreboard } from "./scoreboard.js";

export interface Batter { name: string; runs: number; balls: number; fours: number; sixes: number; out: string | null }
export interface Bowler { name: string; wickets: number; runs: number; legalBalls: number }

/** Batting and bowling figures of one innings */
export function inningsStats(balls: readonly Ball[]) {
  const batters = new Map<string, Batter>();
  const bowlers = new Map<string, Bowler>();
  const batter = (name: string) => {
    let row = batters.get(name);
    if (!row) batters.set(name, (row = { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null }));
    return row;
  };
  let partnership = 0;
  for (const b of balls) {
    const striker = batter(b.striker);
    batter(b.nonStriker);
    striker.runs += b.runsBat;
    if (b.extraType !== "wide") striker.balls++;
    if (b.runsBat === 4) striker.fours++;
    if (b.runsBat === 6) striker.sixes++;

    const bowler = bowlers.get(b.bowler) ?? { name: b.bowler, wickets: 0, runs: 0, legalBalls: 0 };
    bowlers.set(b.bowler, bowler);
    // Byes and leg byes are not charged to the bowler, and run outs are not his wicket
    bowler.runs += b.runsBat + (b.extraType === "wide" || b.extraType === "noball" ? b.extraRuns : 0);
    if (b.isLegal) bowler.legalBalls++;
    partnership += b.runsBat + b.extraRuns;
    if (b.isWicket) {
      if (b.dismissal !== "run out") bowler.wickets++;
      batter(b.dismissed!).out = b.dismissal;
      partnership = 0;
    }
  }
  return {
    score: computeScoreboard(balls),
    extras: balls.reduce((sum, b) => sum + b.extraRuns, 0),
    batters: [...batters.values()],
    bowlers: [...bowlers.values()],
    partnership,
  };
}
