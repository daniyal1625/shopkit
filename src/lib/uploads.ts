import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getServerEnv } from "@/lib/env";

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export type DetectedImageType = {
  mime: "image/png" | "image/jpeg" | "image/webp";
  ext: "png" | "jpg" | "webp";
};

export const STORAGE_KEY_PATTERN = /^[a-f0-9]{32}\.(png|jpg|webp)$/;

export class UploadError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "UploadError";
    this.code = code;
    this.status = status;
  }
}

function startsWithBytes(buffer: Uint8Array, bytes: number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

/**
 * Magic-byte sniffing. Never rely on the client-supplied filename or MIME.
 * Deliberately excludes SVG, HTML and every other active content type.
 */
export function detectImageType(buffer: Uint8Array): DetectedImageType | null {
  if (startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mime: "image/png", ext: "png" };
  }
  if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    startsWithBytes(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    startsWithBytes(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

export function uploadDir(): string {
  // UPLOAD_DIR is runtime configuration, so the path cannot be traced at build time.
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), getServerEnv().UPLOAD_DIR);
}

export function buildStorageKey(ext: DetectedImageType["ext"]): string {
  return `${randomBytes(16).toString("hex")}.${ext}`;
}

/** Resolves a storage key inside the upload directory or throws. */
export function resolveUploadPath(key: string): string {
  if (!STORAGE_KEY_PATTERN.test(key)) {
    throw new UploadError("INVALID_KEY", "Invalid upload key.", 400);
  }
  const base = uploadDir();
  // UPLOAD_DIR is runtime configuration, so the path cannot be traced at build time.
  const resolved = path.resolve(/* turbopackIgnore: true */ base, key);
  if (path.dirname(resolved) !== base) {
    throw new UploadError("INVALID_KEY", "Invalid upload key.", 400);
  }
  return resolved;
}

export function contentTypeForKey(key: string): string {
  if (key.endsWith(".png")) return "image/png";
  if (key.endsWith(".jpg")) return "image/jpeg";
  if (key.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

export async function saveUploadedImage(
  buffer: Uint8Array,
  declaredType?: string | null,
): Promise<{ key: string; url: string; mime: string; size: number }> {
  if (buffer.byteLength === 0) {
    throw new UploadError("EMPTY_FILE", "The uploaded file is empty.", 400);
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new UploadError("FILE_TOO_LARGE", "Images must be 3 MB or smaller.", 413);
  }

  const detected = detectImageType(buffer);
  if (!detected) {
    throw new UploadError(
      "UNSUPPORTED_TYPE",
      "Only real PNG, JPEG or WebP images are allowed (no SVG or HTML).",
      415,
    );
  }
  if (declaredType && declaredType !== detected.mime) {
    throw new UploadError(
      "TYPE_MISMATCH",
      "The file contents do not match its declared image type.",
      415,
    );
  }

  const directory = uploadDir();
  await mkdir(directory, { recursive: true });
  const key = buildStorageKey(detected.ext);
  const target = resolveUploadPath(key);
  await writeFile(target, buffer, { flag: "wx", mode: 0o644 });
  return { key, url: `/uploads/${key}`, mime: detected.mime, size: buffer.byteLength };
}

export async function readUploadedImage(
  key: string,
): Promise<{ data: Buffer; contentType: string } | null> {
  const target = resolveUploadPath(key);
  try {
    const data = await readFile(target);
    return { data, contentType: contentTypeForKey(key) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw error;
  }
}
