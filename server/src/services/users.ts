import type pg from "pg";

export type Role = "fan" | "admin";
export interface User { id: number; email: string; name: string; role: Role }
export interface UserWithHash extends User { passwordHash: string }

export interface UserRepo {
  /** Creates a fan. Returns null if the email is already taken. */
  createFan(email: string, passwordHash: string, name: string): Promise<User | null>;
  findByEmail(email: string): Promise<UserWithHash | null>;
  findRole(id: number): Promise<Role | null>;
}

export function pgUserRepo(pool: pg.Pool): UserRepo {
  return {
    async createFan(email, passwordHash, name) {
      const { rows } = await pool.query<User>(
        `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING RETURNING id, email, name, role`,
        [email, passwordHash, name],
      );
      return rows[0] ?? null;
    },
    async findByEmail(email) {
      const { rows } = await pool.query<UserWithHash>(
        `SELECT id, email, name, role, password_hash AS "passwordHash" FROM users WHERE email = $1`,
        [email],
      );
      return rows[0] ?? null;
    },
    async findRole(id) {
      const { rows } = await pool.query<{ role: Role }>("SELECT role FROM users WHERE id = $1", [id]);
      return rows[0]?.role ?? null;
    },
  };
}
