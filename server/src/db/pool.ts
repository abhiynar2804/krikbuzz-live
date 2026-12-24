import pg from "pg";

export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10_000 });
  // Without a listener, a dropped idle connection would crash the process
  pool.on("error", (err) => console.error("Database pool error:", err.message));
  return pool;
}
