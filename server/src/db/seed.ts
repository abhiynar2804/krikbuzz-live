import type pg from "pg";
import { hashPassword, parseCredentials } from "../services/auth.js";

export async function seedAdmin(pool: pg.Pool, email: string, password: string): Promise<void> {
  const parsed = parseCredentials({ email, password });
  if (!parsed.ok || password.length < 8) {
    throw new Error("ADMIN_EMAIL must be valid and ADMIN_PASSWORD must be 8 to 72 characters");
  }
  // Updates an existing admin's password, but never promotes an account that signed up as a fan
  const result = await pool.query(
    `INSERT INTO users (email, password_hash, name, role) VALUES ($1, $2, 'Admin', 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash
     WHERE users.role = 'admin'`,
    [parsed.value.email, await hashPassword(parsed.value.password)],
  );
  if (result.rowCount === 0) {
    console.warn("Admin not seeded: ADMIN_EMAIL already belongs to a fan account");
  }
}
