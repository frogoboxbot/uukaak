import "server-only";
import crypto from "crypto";
import { cookies } from "next/headers";
import { encrypt, decrypt } from "@/lib/crypto";

const ADMIN_SESSION_COOKIE = "uukaak_admin_session";

function getConfiguredAdminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  if (!value || value.trim().length === 0) {
    return null;
  }
  return value;
}

/**
 * Returns whether ADMIN_PASSWORD is configured in server environment variables.
 */
export function isAdminPasswordConfigured(): boolean {
  return getConfiguredAdminPassword() !== null;
}

/**
 * Verifies the provided password against process.env.ADMIN_PASSWORD using constant-time comparison.
 * Fails closed when ADMIN_PASSWORD is not configured.
 */
export async function verifyAdminPassword(password: string): Promise<boolean> {
  const configured = getConfiguredAdminPassword();
  if (!configured) {
    console.error("[Admin Auth] ADMIN_PASSWORD env variable is not configured. Login blocked.");
    return false;
  }

  const providedHash = crypto.createHash("sha256").update(password, "utf8").digest();
  const configuredHash = crypto.createHash("sha256").update(configured, "utf8").digest();
  return crypto.timingSafeEqual(providedHash, configuredHash);
}

export async function createAdminSession(): Promise<void> {
  const cookieStore = await cookies();
  const sessionPayload = JSON.stringify({
    role: "admin",
    createdAt: Date.now(),
  });
  const encryptedSession = encrypt(sessionPayload);

  cookieStore.set(ADMIN_SESSION_COOKIE, encryptedSession, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  });
}

export async function deleteAdminSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  if (!isAdminPasswordConfigured()) {
    return false;
  }

  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!sessionCookie) return false;

  try {
    const decrypted = decrypt(sessionCookie);
    if (!decrypted) return false;
    const payload = JSON.parse(decrypted) as { role?: string };
    return Boolean(payload && payload.role === "admin");
  } catch {
    return false;
  }
}
