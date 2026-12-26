import type { Ball, BallRepo } from "../services/balls.js";
import { generateJson, LlmError } from "./gemini.js";
import { onlyUses } from "./numbers.js";

export function templateLine(b: Ball): string {
  const who = `${b.bowler} to ${b.striker}`;
  if (b.isWicket) return `${who}: OUT! ${b.dismissed} is ${b.dismissal}.`;
  if (b.extraType === "wide") return `${who}: wide, down the wrong line.`;
  if (b.extraType === "noball") return `${who}: no-ball${b.runsBat ? `, and ${b.runsBat} off the bat` : ""}.`;
  if (b.extraType) return `${who}: they sneak a ${b.extraType === "bye" ? "bye" : "leg bye"}.`;
  if (b.runsBat === 6) return `${who}: SIX, launched over the rope!`;
  if (b.runsBat === 4) return `${who}: FOUR, finds the boundary!`;
  if (b.runsBat === 0) return `${who}: dot ball, no run.`;
  return `${who}: ${b.runsBat} run${b.runsBat > 1 ? "s" : ""} taken.`;
}

/** Rejects a generated line that claims something this delivery does not show */
export function isFaithful(line: string, b: Ball): boolean {
  if (!line || line.length > 160 || /[\r\n]/.test(line)) return false;
  if (!onlyUses(line, [b.runsBat, b.runsBat + b.extraRuns])) return false;
  if (!b.isWicket && /\b(?:out|wicket|bowled him|caught|lbw|stumped|dismiss\w*)\b/i.test(line)) return false;
  if (b.runsBat !== 4 && /\b(?:four|boundary)\b/i.test(line)) return false;
  if (b.runsBat !== 6 && /\b(?:six|maximum)\b/i.test(line)) return false;
  return true;
}

const system = `Write one short, lively line of cricket commentary (under 20 words) about this single delivery.
Use only the fields given. Do not mention scores, overs, records, teams, field positions or earlier balls.
Any number you write must be the runs of this delivery.`;

export interface CommentatorDeps {
  balls: Pick<BallRepo, "setCommentary">;
  publish(matchId: string, seq: number, commentary: string): void;
  /** Connected fans. The LLM quota is not spent while nobody is watching. */
  watchers(): number;
  apiKey?: string;
  /** LLM lines per minute; the rest use the template */
  perMinute?: number;
  request?: typeof fetch;
  now?: () => number;
}

/** Call after the ball has been published. Never throws. */
export function createCommentator(deps: CommentatorDeps) {
  const { balls, publish, watchers, apiKey, perMinute = 8, request = fetch, now = Date.now } = deps;
  let calls: number[] = [];
  let pausedUntil = 0;

  async function write(b: Ball): Promise<string> {
    const time = now();
    calls = calls.filter((t) => time - t < 60_000);
    if (!apiKey || !watchers() || time < pausedUntil || calls.length >= perMinute) return templateLine(b);
    calls.push(time);
    try {
      const { bowler, striker, runsBat, extraRuns, extraType, isWicket, dismissal, dismissed } = b;
      const data = JSON.stringify({ bowler, striker, runsBat, extraRuns, extraType, isWicket, dismissal, dismissed });
      const reply = await generateJson(system, data, { line: { type: "string" } }, apiKey, request);
      const line = typeof reply?.line === "string" ? reply.line.trim() : "";
      return isFaithful(line, b) ? line : templateLine(b);
    } catch (error) {
      // Out of quota: stop asking for a while
      if (error instanceof LlmError && error.status === 429) pausedUntil = now() + 5 * 60_000;
      return templateLine(b);
    }
  }

  return async (ball: Ball): Promise<void> => {
    try {
      const line = await write(ball);
      await balls.setCommentary(ball.seq, line);
      publish(ball.matchId, ball.seq, line);
    } catch (error) {
      console.error("Commentary failed:", error instanceof Error ? error.message : error);
    }
  };
}
