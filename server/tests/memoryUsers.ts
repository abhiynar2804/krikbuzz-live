import type { UserRepo, UserWithHash } from "../src/services/users.js";

export function memoryUsers() {
  const rows: UserWithHash[] = [];
  const repo: UserRepo = {
    async createFan(email, passwordHash, name) {
      if (rows.some((u) => u.email === email)) return null;
      const row: UserWithHash = { id: rows.length + 1, email, name, role: "fan", passwordHash };
      rows.push(row);
      const { passwordHash: _, ...user } = row;
      return user;
    },
    findByEmail: async (email) => rows.find((u) => u.email === email) ?? null,
    findRole: async (id) => rows.find((u) => u.id === id)?.role ?? null,
  };
  return { repo, rows };
}
