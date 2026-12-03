/**
 * Client-side photo shrinking, shared by the KYC govt-ID upload (1600 px) and the corporate handover photo
 * (1280 px). Vercel rejects a function request body over 4.5 MB, and a phone camera photo is often 4–8 MB.
 */

export interface ShrinkOptions {
  /** Longest side in pixels; smaller photos keep their size. */
  maxSide: number;
  /** JPEG quality, 0 to 1. */
  quality: number;
  /** File name (without extension) when the original has none. */
  fallbackName: string;
}

/** Returns a JPEG no larger than `maxSide`, or null when the browser can't decode the image (e.g. HEIC). */
export async function shrinkImage(file: File, { maxSide, quality, fallbackName }: ShrinkOptions): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null; // e.g. HEIC on Android Chrome: the browser can't decode it
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return null;
  }
  // JPEG has no alpha: paint white first so transparent PNG screenshots don't turn black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) return null;
  const base = file.name.replace(/\.[^.]+$/, "") || fallbackName;
  return new File([blob], `${base}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}
