import QRCode from "qrcode";

/** The volunteer app's address: /v on this site (localhost in dev, tgcg.run live). */
export function volunteerAppUrl(): string {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://tgcg.run").replace(/\/+$/, "");
  return `${base}/v`;
}

/** The address without the scheme, for print and labels ("tgcg.run/v"). */
export function volunteerAppLabel(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/** A QR code for a constant string of ours (a URL, a practice code) as an SVG string: safe to render as markup. */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
}

/** The volunteer app's QR code. Made on the server from our own constant URL. */
export async function volunteerAppQrSvg(url: string): Promise<string> {
  return qrSvg(url);
}
