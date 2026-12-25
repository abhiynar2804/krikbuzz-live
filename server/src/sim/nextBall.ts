import type { NewBall } from "../services/balls.js";
import { computeScoreboard } from "../services/scoreboard.js";
import { sidesFor } from "./teams.js";

type Outcome = Pick<NewBall, "runsBat" | "extraRuns" | "extraType" | "isLegal" | "isWicket" | "dismissal">;

const legal: Outcome = { runsBat: 0, extraRuns: 0, extraType: null, isLegal: true, isWicket: false, dismissal: null };

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]!;
}

/** Weighted roughly like T20 cricket */
function outcome(random: () => number): Outcome {
  const roll = random();
  if (roll < 0.04) return { ...legal, extraRuns: 1, extraType: "wide", isLegal: false };
  if (roll < 0.05) {
    return { ...legal, runsBat: pick([0, 1, 4, 6], random), extraRuns: 1, extraType: "noball", isLegal: false };
  }
  if (roll < 0.07) return { ...legal, extraRuns: 1, extraType: pick(["bye", "legbye"] as const, random) };
  if (roll < 0.12) {
    return { ...legal, isWicket: true, dismissal: pick(["bowled", "caught", "caught", "lbw", "run out", "stumped"], random) };
  }
  return { ...legal, runsBat: pick([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 3, 4, 4, 4, 6], random) };
}

export function inningsOver(balls: readonly NewBall[]): boolean {
  const { legalBalls, wickets } = computeScoreboard(balls);
  return legalBalls >= 120 || wickets >= 10;
}

/** Who is at the crease for the delivery after these ones */
function crease(balls: readonly NewBall[], order: readonly string[]): [striker: string, nonStriker: string] {
  const last = balls.at(-1);
  if (!last) return [order[0]!, order[1]!];

  let { striker, nonStriker } = last;
  const { wickets, legalBalls } = computeScoreboard(balls);
  if (last.isWicket) {
    const incoming = order[wickets + 1]!;
    if (last.dismissed === striker) striker = incoming;
    else nonStriker = incoming;
  }
  // The one-run penalty on a wide or no-ball is not run by the batters
  const penalty = last.isLegal ? 0 : 1;
  let swap = (last.runsBat + last.extraRuns - penalty) % 2 === 1;
  if (last.isLegal && legalBalls % 6 === 0) swap = !swap;
  return swap ? [nonStriker, striker] : [striker, nonStriker];
}

/**
 * The next delivery, derived only from the balls already bowled in the latest innings,
 * so the match resumes correctly after a restart.
 */
export function nextBall(matchId: string, current: readonly NewBall[], random: () => number = Math.random): NewBall {
  const last = current.at(-1);
  const startNew = !last || inningsOver(current);
  const innings = last ? last.innings + (startNew ? 1 : 0) : 1;
  const balls = startNew ? [] : current;

  const { batting, bowling } = sidesFor(innings);
  const { legalBalls } = computeScoreboard(balls);
  const over = Math.floor(legalBalls / 6) + 1;
  const [striker, nonStriker] = crease(balls, batting.players);
  const result = outcome(random);

  return {
    matchId,
    innings,
    over,
    ball: (legalBalls % 6) + 1,
    striker,
    nonStriker,
    // Five bowlers in rotation: four overs each, never two in a row
    bowler: bowling.players[6 + ((over - 1) % 5)]!,
    ...result,
    dismissed: !result.isWicket ? null : result.dismissal === "run out" && random() < 0.5 ? nonStriker : striker,
  };
}
