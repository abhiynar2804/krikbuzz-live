import { scoreOver, withMatchLock, type Leader } from "./predictions.js";
import type pg from "pg";

export type ExtraType = "wide" | "noball" | "bye" | "legbye";

export interface NewBall {
  matchId: string;
  innings: number;
  /** 1 to 20 */
  over: number;
  /** Position in the over, 1 to 6. A wide or no-ball shares it with the delivery that replaces it. */
  ball: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extraRuns: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  isWicket: boolean;
  dismissal: string | null;
  dismissed: string | null;
}

export interface Ball extends NewBall {
  seq: number;
  commentary: string | null;
  createdAt: string;
}

export interface BallRepo {
  insert(ball: NewBall): Promise<Ball>;
  /** Balls of the match with a greater seq, oldest first, up to limit */
  since(matchId: string, seq: number, limit?: number): Promise<Ball[]>;
  /** All balls of the most recent innings, oldest first */
  currentInnings(matchId: string): Promise<Ball[]>;
  /** All balls of one innings, oldest first */
  innings(matchId: string, innings: number): Promise<Ball[]>;
  setCommentary(seq: number, commentary: string): Promise<void>;
}

const columns = `seq, match_id AS "matchId", innings, over_number AS "over", ball_in_over AS "ball",
  striker, non_striker AS "nonStriker", bowler, runs_bat AS "runsBat", extra_runs AS "extraRuns",
  extra_type AS "extraType", is_legal AS "isLegal", is_wicket AS "isWicket", dismissal, dismissed,
  commentary, created_at AS "createdAt"`;

type Row = Omit<Ball, "createdAt"> & { createdAt: Date };
const toBall = (row: Row): Ball => ({ ...row, createdAt: row.createdAt.toISOString() });

export const PAGE_SIZE = 1000;

/** Everything after seq, a page at a time, so a long history never sits in memory at once */
export async function* pagesSince(balls: Pick<BallRepo, "since">, matchId: string, seq: number, size = PAGE_SIZE) {
  for (let page: Ball[]; ; seq = page.at(-1)!.seq) {
    page = await balls.since(matchId, seq, size);
    if (page.length) yield page;
    if (page.length < size) return;
  }
}

export function pgBallRepo(pool: pg.Pool, publish?: (matchId: string, leaders: Leader[]) => void): BallRepo {
  return {
    async insert(b) {
      const { ball, leaders } = await withMatchLock(pool, b.matchId, async db => {
        const result = await db.query<Row>(
          `INSERT INTO balls (match_id, innings, over_number, ball_in_over, striker, non_striker, bowler,
             runs_bat, extra_runs, extra_type, is_legal, is_wicket, dismissal, dismissed)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           RETURNING ${columns}`,
          [b.matchId, b.innings, b.over, b.ball, b.striker, b.nonStriker, b.bowler,
            b.runsBat, b.extraRuns, b.extraType, b.isLegal, b.isWicket, b.dismissal, b.dismissed],
        );
        return { ball: toBall(result.rows[0]!), leaders: await scoreOver(db, b) };
      });
      if (leaders) publish?.(b.matchId, leaders);
      return ball;
    },
    async since(matchId, seq, limit) {
      const result = await pool.query<Row>(
        `SELECT ${columns} FROM balls WHERE match_id = $1 AND seq > $2::bigint ORDER BY seq LIMIT $3`,
        // A null limit means no limit
        [matchId, seq, limit ?? null],
      );
      return result.rows.map(toBall);
    },
    async innings(matchId, innings) {
      const result = await pool.query<Row>(
        `SELECT ${columns} FROM balls WHERE match_id = $1 AND innings = $2 ORDER BY seq`,
        [matchId, innings],
      );
      return result.rows.map(toBall);
    },
    async setCommentary(seq, commentary) {
      await pool.query("UPDATE balls SET commentary = $2 WHERE seq = $1", [seq, commentary]);
    },
    async currentInnings(matchId) {
      const result = await pool.query<Row>(
        `SELECT ${columns} FROM balls
         WHERE match_id = $1 AND innings = (SELECT max(innings) FROM balls WHERE match_id = $1)
         ORDER BY seq`,
        [matchId],
      );
      return result.rows.map(toBall);
    },
  };
}
