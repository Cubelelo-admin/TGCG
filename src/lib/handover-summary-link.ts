import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * The handover summary's link (17 Dec): /api/handover-summary/<order id>.<signature>. It needs no sign-in, so the
 * receiver can scan it at the desk: the signature (an HMAC of the order id) means only someone given the link opens it.
 */

const SALT = "handover-summary:v1:";

function key(): string {
  const k = process.env.HANDOVER_SUMMARY_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new Error("handover summary: no signing key");
  return k;
}

const sign = (orderId: string) =>
  createHmac("sha256", key())
    .update(SALT + orderId)
    .digest("base64url")
    .slice(0, 22);

/** The link's token: the order id and its signature. */
export function summaryToken(orderId: string): string {
  return `${orderId}.${sign(orderId)}`;
}

/** The order id a token stands for, or null when it isn't one of ours. */
export function orderOfToken(token: string): string | null {
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  const want = Buffer.from(sign(m[1]));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1] : null;
}

/** The summary's address on this site (tgcg.run live). */
export function summaryUrl(orderId: string): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://tgcg.run").replace(/\/+$/, "");
  return `${base}/api/handover-summary/${summaryToken(orderId)}`;
}
