import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

const ROUNDS = 10;
// Compared against when the email is unknown, so both failures take similar time
export const dummyHash = bcrypt.hashSync("not-a-real-password", ROUNDS);

export const hashPassword = (password: string) => bcrypt.hash(password, ROUNDS);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

export function signToken(userId: number, secret: string): string {
  return jwt.sign({}, secret, { subject: String(userId), expiresIn: "7d", algorithm: "HS256" });
}

export function verifyToken(token: string, secret: string): number | null {
  try {
    const payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    const id = typeof payload === "object" ? Number(payload.sub) : NaN;
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseCredentials(body: unknown): Parsed<{ email: string; password: string }> {
  const { email, password } = (body ?? {}) as Record<string, unknown>;
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return { ok: false, error: "A valid email is required" };
  }
  // bcrypt silently ignores everything after 72 bytes
  if (typeof password !== "string" || !password || Buffer.byteLength(password) > 72) {
    return { ok: false, error: "Password is required (72 bytes maximum)" };
  }
  return { ok: true, value: { email: email.trim().toLowerCase(), password } };
}

export function parseSignup(body: unknown): Parsed<{ email: string; password: string; name: string }> {
  const credentials = parseCredentials(body);
  if (!credentials.ok) return credentials;
  if (credentials.value.password.length < 8) {
    return { ok: false, error: "Password must be at least 8 characters" };
  }
  const { name } = body as Record<string, unknown>;
  if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
    return { ok: false, error: "Name is required (50 characters maximum)" };
  }
  return { ok: true, value: { ...credentials.value, name: name.trim() } };
}
