import "server-only";
import { createServiceClient } from "@/lib/supabase/server";

export const SITE_ASSET_IDS = ["race-information", "rules-faq", "race-day-information", "raigarh-race-information"] as const;
export type SiteAssetId = (typeof SITE_ASSET_IDS)[number];

export function isSiteAssetId(id: string): id is SiteAssetId {
  return (SITE_ASSET_IDS as readonly string[]).includes(id);
}

export interface SiteAsset {
  id: SiteAssetId;
  label: string;
  pdf_path: string | null;
  original_filename: string | null;
  updated_at: string;
}

export async function listSiteAssets(): Promise<{ assets: SiteAsset[]; error: string | null }> {
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("site_assets").select("*").order("id");
  return { assets: (data ?? []) as SiteAsset[], error: error?.message ?? null };
}

export async function getSiteAsset(id: SiteAssetId): Promise<SiteAsset | null> {
  const supabase = createServiceClient();
  const { data } = await supabase.from("site_assets").select("*").eq("id", id).maybeSingle();
  return data as SiteAsset | null;
}

/** Public URL for an asset's current PDF — stable across re-uploads since the storage path never changes. */
export function getSiteAssetPublicUrl(pdfPath: string): string {
  const supabase = createServiceClient();
  const {
    data: { publicUrl },
  } = supabase.storage.from("site-assets").getPublicUrl(pdfPath);
  return publicUrl;
}

/**
 * Step 1 of a replace: a one-time signed link the admin's browser uploads the PDF to, straight into
 * Storage. The file never passes through our server, so Vercel's 4.5 MB request limit doesn't apply.
 * The path never changes, so the public link stays the same.
 */
export async function createSiteAssetUploadUrl(
  id: SiteAssetId
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const supabase = createServiceClient();
  const pdfPath = `${id}.pdf`;
  const { data, error } = await supabase.storage
    .from("site-assets")
    .createSignedUploadUrl(pdfPath, { upsert: true });
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Could not start the upload" };
  }
  return { ok: true, path: data.path, token: data.token };
}

/** Step 2: after the browser's upload, check the file landed as a PDF and record it. */
export async function recordSiteAssetUpload(
  id: SiteAssetId,
  originalFilename: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createServiceClient();
  const pdfPath = `${id}.pdf`;

  const { data: info, error: infoError } = await supabase.storage.from("site-assets").info(pdfPath);
  if (infoError || !info) {
    return { ok: false, error: "The upload didn't reach storage: please try again" };
  }
  const contentType = (info as { contentType?: string }).contentType;
  if (contentType && contentType !== "application/pdf") {
    return { ok: false, error: "The stored file isn't a PDF: please upload the PDF again" };
  }

  const { error: dbError } = await supabase
    .from("site_assets")
    .update({ pdf_path: pdfPath, original_filename: originalFilename, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (dbError) {
    return { ok: false, error: dbError.message };
  }

  return { ok: true };
}
