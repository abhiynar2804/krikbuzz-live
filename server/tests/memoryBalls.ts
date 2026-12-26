import type { Ball, BallRepo } from "../src/services/balls.js";

export function memoryBalls() {
  const rows: Ball[] = [];
  const of = (matchId: string) => rows.filter((b) => b.matchId === matchId);
  const repo: BallRepo = {
    async insert(ball) {
      const row: Ball = { ...ball, seq: rows.length + 1, commentary: null, createdAt: new Date().toISOString() };
      rows.push(row);
      return row;
    },
    since: async (matchId, seq, limit) => of(matchId).filter((b) => b.seq > seq).slice(0, limit),
    innings: async (matchId, innings) => of(matchId).filter((b) => b.innings === innings),
    async setCommentary(seq, commentary) {
      rows.find((b) => b.seq === seq)!.commentary = commentary;
    },
    currentInnings: async (matchId) => of(matchId).filter((b) => b.innings === of(matchId).at(-1)?.innings),
  };
  return { repo, rows };
}
