"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SiteAsset } from "@/lib/site-assets";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { Button, Icon, StatusPill } from "@/components/ds";

/** One race asset. readOnly (View on Configuration, 0058): its state and link, no file input and no Upload / Replace. */
export default function UploadAssetCard({ asset, readOnly = false }: { asset: SiteAsset; readOnly?: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Only PDF files are allowed");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setUploading(true);
    const sizeMb = `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    const post = (payload: object) =>
      fetch(`/api/admin/assets/${asset.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

    try {
      // 1. A one-time signed link. 2. The browser uploads the PDF straight to Storage (not through
      // our server, whose requests stop at 4.5 MB). 3. The server checks it and records it.
      const start = await post({ action: "start" });
      const startBody = await start.json().catch(() => ({}));
      if (!start.ok || !startBody.token) {
        setError(startBody.error ?? "Couldn't start the upload: please try again");
        return;
      }

      const { error: uploadError } = await createBrowserSupabaseClient()
        .storage.from("site-assets")
        .uploadToSignedUrl(startBody.path, startBody.token, file, { contentType: "application/pdf", upsert: true });
      if (uploadError) {
        setError(`Upload failed (${sizeMb}): ${uploadError.message}`);
        return;
      }

      const finish = await post({ action: "finish", filename: file.name });
      if (!finish.ok) {
        const finishBody = await finish.json().catch(() => ({}));
        setError(finishBody.error ?? "Uploaded, but couldn't record it: please try again");
        return;
      }

      router.refresh();
    } catch {
      setError(`Upload failed (${sizeMb}): check the connection and try again`);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-12 border border-line bg-white px-3 py-6">
      {/* Settings-card header: 42px icon tile inline with the title. */}
      <div className="flex items-center gap-3">
        <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10.5px] bg-surface-tertiary text-ink">
          <Icon name="file" size={18} />
        </div>
        <h2 className="min-w-0 flex-1 break-words text-20 font-medium text-ink">{asset.label}</h2>
        {asset.pdf_path ? (
          <StatusPill tone="active">Uploaded</StatusPill>
        ) : (
          <StatusPill tone="pending">Missing</StatusPill>
        )}
      </div>

      {asset.pdf_path ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="flex min-w-0 items-center gap-1.5 text-14 text-ink">
            <Icon name="checkCircle" size={16} className="shrink-0 text-on-tint-green" />
            <span className="truncate">{asset.original_filename ?? "PDF uploaded"}</span>
          </p>
          <p className="text-12 text-ink-muted">
            Updated {new Date(asset.updated_at).toLocaleString("en-IN")}
          </p>
          <a
            href={`/api/assets/${asset.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex w-fit items-center gap-1 text-14 text-link hover:underline"
          >
            View current PDF
            <Icon name="external" size={14} />
          </a>
        </div>
      ) : (
        <p className="text-14 text-ink-muted">No PDF uploaded yet.</p>
      )}

      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-12 text-[#D92D20]">
          <Icon name="alert" size={14} className="shrink-0" />
          {error}
        </p>
      )}

      {!readOnly && (
        <div className="mt-auto pt-1">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf"
            onChange={onFileChange}
            disabled={uploading}
            className="hidden"
          />
          <Button
            type="button"
            variant={asset.pdf_path ? "outline" : "dark"}
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            <Icon name={uploading ? "clock" : asset.pdf_path ? "refresh" : "upload"} size={16} />
            {uploading ? "Uploading..." : asset.pdf_path ? "Replace PDF" : "Upload PDF"}
          </Button>
        </div>
      )}
    </div>
  );
}
