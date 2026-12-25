import type { Ball, BallRepo } from "../services/balls.js";
import { nextBall } from "./nextBall.js";

export const DEMO_MATCH_ID = "demo";
// Below the 3 second requirement, leaving room for database latency
const BALL_INTERVAL_MS = 2500;

export interface Simulator {
  /** Bowls and stores one ball */
  bowl(): Promise<Ball>;
  start(): void;
  stop(): void;
}

export function createSimulator(
  balls: BallRepo,
  intervalMs = BALL_INTERVAL_MS,
  onBall: (ball: Ball) => void = () => {},
): Simulator {
  let queue: Promise<unknown> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let running = false;

  // Calls are queued so the timer and the admin route never read the same state
  function bowl(): Promise<Ball> {
    const result = queue.then(async () => {
      const ball = await balls.insert(nextBall(DEMO_MATCH_ID, await balls.currentInnings(DEMO_MATCH_ID)));
      // Published inside the queue, so listeners get balls in seq order
      onBall(ball);
      return ball;
    });
    queue = result.catch(() => {});
    return result;
  }

  async function tick() {
    const started = Date.now();
    try {
      await bowl();
    } catch (error) {
      console.error("Simulator could not bowl:", error instanceof Error ? error.message : error);
    }
    if (running) timer = setTimeout(tick, Math.max(0, intervalMs - (Date.now() - started)));
  }

  return {
    bowl,
    start() {
      if (running) return;
      running = true;
      void tick();
    },
    stop() {
      running = false;
      clearTimeout(timer);
    },
  };
}
