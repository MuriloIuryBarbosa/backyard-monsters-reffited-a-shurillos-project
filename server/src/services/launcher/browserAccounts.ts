import { createHash, randomBytes } from "node:crypto";
import { User } from "../../database/models/user.model.js";
import { postgres } from "../../server.js";

export const browserAccountLifetimeMs = 365 * 24 * 60 * 60 * 1000;
const browserDeviceFormat = /^[A-Za-z0-9_-]{43}$/;

export const browserDeviceHash = (cookie: string | undefined): string | null =>
  cookie && browserDeviceFormat.test(cookie) ? createHash("sha256").update(cookie).digest("hex") : null;

export const newBrowserDevice = () => randomBytes(32).toString("base64url");

type SavedBrowserAccount = { id: number; username: string; email: string };

export const listBrowserAccounts = async (deviceHash: string, requireVerified: boolean) =>
  postgres.em.getConnection().execute<SavedBrowserAccount[]>(`SELECT u.userid AS id, u.username, u.email
    FROM bym.browser_saved_account a JOIN bym."user" u ON u.userid = a.user_id
    WHERE a.device_hash = ? AND a.expires_at > clock_timestamp() AND a.session_version = u.website_session_version
      AND NOT u.banned AND u.archived_at IS NULL AND (NOT ? OR u.discord_verified)
    ORDER BY a.updated_at DESC, u.userid`, [deviceHash, requireVerified]);

export async function rememberBrowserAccount(deviceHash: string, user: User) {
  await postgres.em.getConnection().execute(`INSERT INTO bym.browser_saved_account (device_hash, user_id, session_version, expires_at)
    VALUES (?, ?, ?, clock_timestamp() + interval '365 days')
    ON CONFLICT (device_hash, user_id) DO UPDATE SET session_version = EXCLUDED.session_version,
      expires_at = EXCLUDED.expires_at, updated_at = clock_timestamp()
    WHERE browser_saved_account.session_version <= EXCLUDED.session_version`, [deviceHash, user.userid, user.website_session_version]);
}

export async function forgetBrowserAccount(deviceHash: string, userId: number) {
  await postgres.em.getConnection().execute(`DELETE FROM bym.browser_saved_account WHERE device_hash = ? AND user_id = ?`, [deviceHash, userId]);
}

export async function rememberedBrowserUser(deviceHash: string, userId: number, requireVerified: boolean) {
  const [account] = await postgres.em.getConnection().execute<{ version: number }[]>(`UPDATE bym.browser_saved_account a
    SET expires_at = clock_timestamp() + interval '365 days', updated_at = clock_timestamp()
    FROM bym."user" u WHERE a.device_hash = ? AND a.user_id = ? AND a.user_id = u.userid
      AND a.expires_at > clock_timestamp() AND a.session_version = u.website_session_version
      AND NOT u.banned AND u.archived_at IS NULL AND (NOT ? OR u.discord_verified)
    RETURNING a.session_version AS version`, [deviceHash, userId, requireVerified]);
  if (!account) return null;
  const user = await postgres.em.findOne(User, { userid: userId });
  if (!user || user.banned || user.archived_at || user.website_session_version !== account.version || (requireVerified && !user.discord_verified)) return null;
  return user;
}
