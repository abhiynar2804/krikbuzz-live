import type { Ball, BallRepo } from "../services/balls.js";
import { inningsStats } from "../services/stats.js";
import { inningsOver } from "../sim/nextBall.js";
import { sidesFor } from "../sim/teams.js";
import { isGrounded } from "./ask.js";
import { generateJson } from "./gemini.js";

export interface Summary { innings: number; summary: string; highlights: string[] }

/** Facts and highlights come from code, so nothing here can be invented */
export function summarise(balls: readonly Ball[]): Summary {
  const { score, batters, bowlers } = inningsStats(balls);
  const innings = balls.at(-1)!.innings;
  const bat = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]!;
  const bowl = [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0]!;
  const overs = new Map<number, number>();
  for (const b of balls) overs.set(b.over, (overs.get(b.over) ?? 0) + b.runsBat + b.extraRuns);
  const [over, runs] = [...overs].sort((a, b) => b[1] - a[1])[0]!;
  return {
    innings,
    summary: `${sidesFor(innings).batting.name} made ${score.runs} for ${score.wickets} in ${score.overs} overs.`,
    highlights: [
      `Top score: ${bat.name}, ${bat.runs} off ${bat.balls} balls.`,
      `Best bowling: ${bowl.name}, ${bowl.wickets} for ${bowl.runs}.`,
      `Biggest over: over ${over}, ${runs} runs.`,
    ],
  };
}

/** The latest finished innings, worded once by the model and then cached */
export function createSummariser({ balls, apiKey, request = fetch }: {
  balls: Pick<BallRepo, "currentInnings" | "innings">;
  apiKey?: string;
  request?: typeof fetch;
}) {
  let cached: { key: string; value: Promise<Summary> } | undefined;

  async function write(matchId: string, innings: number): Promise<Summary> {
    const facts = summarise(await balls.innings(matchId, innings));
    if (!apiKey) return facts;
    try {
      const supplied = [facts.summary, ...facts.highlights].join(" ");
      const reply = await generateJson(
        "Write a two sentence cricket innings summary using only these facts. Do not add or calculate anything.",
        supplied, { summary: { type: "string" } }, apiKey, request,
      );
      const summary = typeof reply?.summary === "string" ? reply.summary.trim() : "";
      return isGrounded(summary, supplied) ? { ...facts, summary } : facts;
    } catch {
      return facts;
    }
  }

  return async (matchId: string): Promise<Summary | null> => {
    const current = await balls.currentInnings(matchId);
    if (!current.length) return null;
    const innings = current.at(-1)!.innings - (inningsOver(current) ? 0 : 1);
    if (innings < 1) return null;
    const key = `${matchId}:${innings}`;
    if (cached?.key !== key) cached = { key, value: write(matchId, innings) };
    return cached.value.catch((error) => {
      cached = undefined;
      throw error;
    });
  };
}
