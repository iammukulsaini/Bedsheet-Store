import crypto from "node:crypto";
import path from "node:path";

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
} as const;

export type AllowedImageMimeType = keyof typeof ALLOWED_IMAGE_MIME_TYPES;

export interface ValidatedImageFile {
  buffer: Buffer;
  mimeType: AllowedImageMimeType;
  extension: string;
  key: string;
}

/** Verifies magic bytes so spoofed MIME types or extensions are rejected. */
function detectImageMimeFromMagicBytes(buffer: Buffer): AllowedImageMimeType | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  // AVIF: ....ftypavif / ....ftypavis
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis" || brand === "mif1") {
      return "image/avif";
    }
  }

  return null;
}

function sanitizeBaseName(filename: string): string {
  const base = path.basename(filename, path.extname(filename)).toLowerCase();
  const cleaned = base.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return (cleaned || "bedsheet-image").slice(0, 48);
}

export async function validateUploadedImage(file: File): Promise<ValidatedImageFile> {
  if (!(file instanceof File) || file.size === 0) {
    throw new ImageValidationError("Please choose a non-empty image file.");
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new ImageValidationError("Image must be 5 MB or smaller.");
  }

  if (file.type && !(file.type in ALLOWED_IMAGE_MIME_TYPES)) {
    throw new ImageValidationError("Only JPG, PNG, WebP, and AVIF images are supported.");
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const detectedMime = detectImageMimeFromMagicBytes(buffer);

  if (!detectedMime) {
    throw new ImageValidationError(
      "The file contents could not be verified as a valid JPG, PNG, WebP, or AVIF image."
    );
  }

  const extension = ALLOWED_IMAGE_MIME_TYPES[detectedMime];
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const safeName = sanitizeBaseName(file.name);
  const uniqueId = crypto.randomUUID().slice(0, 12);
  const key = `products/${ym}/${uniqueId}-${safeName}.${extension}`;

  return {
    buffer,
    mimeType: detectedMime,
    extension,
    key,
  };
}

export class ImageValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageValidationError";
  }
}
