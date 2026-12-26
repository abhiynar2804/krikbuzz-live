import type { Ball } from "../services/balls.js";
import type { Match } from "./live.js";

const KEY = "scorecard";
let balls: Ball[] = [];

/** Keeps the latest score and recent balls on this device */
export function save(match: Match, ball?: Ball) {
  if (ball) balls = [...balls.filter((b) => b.seq < ball.seq), ball].slice(-30);
  try {
    localStorage.setItem(KEY, JSON.stringify({ match, balls }));
  } catch { /* storage full or blocked */ }
}

/** Shows the saved copy while the live one loads. Returns whether there was one. */
export function restore(show: (match: Match, balls: Ball[]) => void): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!saved) return false;
    show(saved.match, saved.balls);
    return true;
  } catch {
    return false;
  }
}

export function setupOffline() {
  void navigator.serviceWorker?.register("/sw.js").catch(() => {});
}
