import type pg from "pg";
import type { NewBall } from "./balls.js";

export const buckets = ["0-5", "6-10", "11+"] as const;
export type Bucket = typeof buckets[number];
export interface Prediction { matchId: string; innings: number; over: number; bucket: Bucket }
export interface Leader { userId: number; name: string; points: number }
export interface PredictionRepo {
  submit(userId: number, pick: Prediction): Promise<"accepted" | "closed" | "duplicate">;
  leaderboard(matchId: string): Promise<Leader[]>;
}

export function pointsFor(bucket: Bucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return [10, 3, 0][Math.abs(buckets.indexOf(bucket) - actual)]!;
}

// Both writers acquire this lock before reading match state. Under READ COMMITTED
// the next statement sees the first delivery even if it committed while we waited.
export async function withMatchLock<T>(pool: pg.Pool, matchId: string, work: (db: pg.PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtext($1))", [matchId]);
    const value = await work(db);
    await db.query("COMMIT");
    return value;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

async function standings(db: pg.Pool | pg.PoolClient, matchId: string) {
  const { rows } = await db.query<Leader>(
    `SELECT u.id AS "userId", u.name, sum(p.points)::int AS points
     FROM predictions p JOIN users u ON u.id = p.user_id
     WHERE p.match_id = $1 AND p.points IS NOT NULL
     GROUP BY u.id ORDER BY points DESC, u.id`, [matchId]);
  return rows;
}

export function pgPredictionRepo(pool: pg.Pool): PredictionRepo {
  return {
    leaderboard: matchId => standings(pool, matchId),
    submit(userId, { matchId, innings, over, bucket }) {
      return withMatchLock(pool, matchId, async db => {
        const { rows } = await db.query(
          `SELECT innings, max(over_number) AS started, count(*) FILTER (WHERE is_wicket)::int AS wickets
           FROM balls WHERE match_id = $1 AND innings = (SELECT max(innings) FROM balls WHERE match_id = $1)
           GROUP BY innings`, [matchId]);
        const current = rows[0];
        const latest = current?.innings ?? 1;
        // A wide starts the over too, so use its number rather than legal ball count.
        const rollover = current?.started === 20 || current?.wickets >= 10;
        const nextInnings = rollover ? latest + 1 : latest;
        const nextOver = rollover ? 1 : (current?.started ?? 0) + 1;
        if (innings !== nextInnings || over !== nextOver) return "closed";
        const result = await db.query(
          `INSERT INTO predictions (user_id, match_id, innings, over_number, bucket)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`, [userId, matchId, innings, over, bucket]);
        return result.rowCount ? "accepted" : "duplicate";
      });
    },
  };
}

// Called inside the delivery transaction. A crash cannot persist the last ball
// without its awards. Extras count towards runs, the tenth wicket also closes a partial over.
export async function scoreOver(db: pg.PoolClient, b: NewBall) {
  if (!b.isLegal || b.ball !== 6) {
    if (!b.isWicket) return;
    const wickets = await db.query(
      "SELECT 1 FROM balls WHERE match_id = $1 AND innings = $2 AND is_wicket", [b.matchId, b.innings]);
    if (wickets.rowCount !== 10) return;
  }
  const key = [b.matchId, b.innings, b.over];
  const { rows } = await db.query(
    `SELECT sum(runs_bat + extra_runs)::int AS runs FROM balls
     WHERE match_id = $1 AND innings = $2 AND over_number = $3`, key);
  const result = await db.query(
    `UPDATE predictions SET points = CASE bucket WHEN '0-5' THEN $4::int WHEN '6-10' THEN $5::int ELSE $6::int END
     WHERE match_id = $1 AND innings = $2 AND over_number = $3 AND points IS NULL`,
    [...key, ...buckets.map(bucket => pointsFor(bucket, rows[0].runs))]);
  if (result.rowCount) return standings(db, b.matchId);
}
