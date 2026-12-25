import type pg from "pg";

export interface ChatMessage {
  id: number;
  matchId: string;
  name: string;
  text: string;
  createdAt: string;
}

export interface ChatRepo {
  recent(matchId: string): Promise<ChatMessage[]>;
  insert(matchId: string, userId: number, text: string): Promise<ChatMessage>;
}

type Row = Omit<ChatMessage, "createdAt"> & { createdAt: Date };
const columns = 'm.id, m.match_id AS "matchId", u.name, m.text, m.created_at AS "createdAt"';
const toMessage = (row: Row): ChatMessage => ({ ...row, createdAt: row.createdAt.toISOString() });

export function pgChatRepo(pool: pg.Pool): ChatRepo {
  return {
    async recent(matchId) {
      const { rows } = await pool.query<Row>(
        `SELECT ${columns} FROM chat_messages m JOIN users u ON u.id = m.user_id
         WHERE m.match_id = $1 ORDER BY m.id DESC LIMIT 50`, [matchId]);
      return rows.reverse().map(toMessage);
    },
    async insert(matchId, userId, text) {
      const { rows } = await pool.query<Row>(
        `WITH saved AS (
           INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3) RETURNING *
         )
         SELECT ${columns} FROM saved m JOIN users u ON u.id = m.user_id`, [matchId, userId, text]);
      return toMessage(rows[0]!);
    },
  };
}

// Reserve before awaiting moderation so concurrent requests cannot all pass.
export function chatLimiter(now = Date.now) {
  const attempts = new Map<number, number[]>();
  return (userId: number) => {
    const time = now();
    const recent = (attempts.get(userId) ?? []).filter(t => time - t < 10_000);
    if (recent.length >= 5) return Math.ceil((recent[0]! + 10_000 - time) / 1000);
    recent.push(time);
    attempts.set(userId, recent);
    setTimeout(() => {
      if (attempts.get(userId) === recent) attempts.delete(userId);
    }, 10_000).unref();
    return 0;
  };
}
