import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetEnvCacheForTests } from "@/lib/env";
import {
  MAX_UPLOAD_BYTES,
  STORAGE_KEY_PATTERN,
  UploadError,
  buildStorageKey,
  contentTypeForKey,
  detectImageType,
  readUploadedImage,
  resolveUploadPath,
  saveUploadedImage,
  uploadDir,
} from "@/lib/uploads";

const TEST_UPLOAD_DIR = "./data/test-uploads-unit";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const SVG_TEXT = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
const HTML_TEXT = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");

function bytesWithPngHeader(totalSize: number): Uint8Array {
  const buffer = new Uint8Array(totalSize);
  buffer.set(PNG_BYTES);
  return buffer;
}

beforeEach(() => {
  process.env.UPLOAD_DIR = TEST_UPLOAD_DIR;
  resetEnvCacheForTests();
});

afterAll(async () => {
  await rm(path.resolve(process.cwd(), TEST_UPLOAD_DIR), { recursive: true, force: true });
});

describe("image type detection", () => {
  it("detects PNG, JPEG and WebP by magic bytes", () => {
    expect(detectImageType(PNG_BYTES)).toEqual({ mime: "image/png", ext: "png" });
    expect(detectImageType(JPEG_BYTES)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(detectImageType(WEBP_BYTES)).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("rejects SVG, HTML, GIF and empty buffers", () => {
    expect(detectImageType(SVG_TEXT)).toBeNull();
    expect(detectImageType(HTML_TEXT)).toBeNull();
    expect(detectImageType(new TextEncoder().encode("GIF89a......"))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
    expect(detectImageType(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });

  it("requires the WEBP marker at offset 8", () => {
    const fakeRiff = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
    expect(detectImageType(fakeRiff)).toBeNull();
  });
});

describe("storage keys and path safety", () => {
  it("generates random 32-hex keys with a safe extension", () => {
    const first = buildStorageKey("png");
    const second = buildStorageKey("png");
    expect(first).toMatch(STORAGE_KEY_PATTERN);
    expect(first).not.toBe(second);
    expect(first.endsWith(".png")).toBe(true);
    expect(buildStorageKey("jpg").endsWith(".jpg")).toBe(true);
    expect(buildStorageKey("webp").endsWith(".webp")).toBe(true);
  });

  it.each([
    "../secret.png",
    "../../etc/passwd.png",
    "..\\secret.png",
    "sub/dir.png",
    "0123456789abcdef0123456789abcdef.svg",
    "0123456789abcdef0123456789abcdef.html",
    "0123456789ABCDEF0123456789abcdef.png",
    "short.png",
    "",
  ])("refuses storage key %j", (key) => {
    expect(() => resolveUploadPath(key)).toThrow(UploadError);
  });

  it("resolves valid keys inside the upload directory", () => {
    const key = "0123456789abcdef0123456789abcdef.webp";
    const resolved = resolveUploadPath(key);
    expect(path.dirname(resolved)).toBe(uploadDir());
    expect(resolved.endsWith(key)).toBe(true);
  });

  it("maps keys to content types", () => {
    expect(contentTypeForKey("a.png")).toBe("image/png");
    expect(contentTypeForKey("a.jpg")).toBe("image/jpeg");
    expect(contentTypeForKey("a.webp")).toBe("image/webp");
    expect(contentTypeForKey("a.svg")).toBe("application/octet-stream");
  });
});

describe("saving uploaded images", () => {
  it("stores a valid PNG under a random key and reads it back", async () => {
    const saved = await saveUploadedImage(PNG_BYTES, "image/png");
    expect(saved.key).toMatch(STORAGE_KEY_PATTERN);
    expect(saved.mime).toBe("image/png");
    expect(saved.url).toBe(`/uploads/${saved.key}`);
    expect(saved.size).toBe(PNG_BYTES.byteLength);

    const read = await readUploadedImage(saved.key);
    expect(read).not.toBeNull();
    expect(read?.contentType).toBe("image/png");
    expect(Array.from(read?.data ?? [])).toEqual(Array.from(PNG_BYTES));
  });

  it("ignores a missing declared type but rejects a mismatched one", async () => {
    const saved = await saveUploadedImage(JPEG_BYTES, null);
    expect(saved.key.endsWith(".jpg")).toBe(true);

    await expect(saveUploadedImage(JPEG_BYTES, "image/png")).rejects.toMatchObject({
      code: "TYPE_MISMATCH",
      status: 415,
    });
    await expect(saveUploadedImage(WEBP_BYTES, "image/jpeg")).rejects.toMatchObject({
      code: "TYPE_MISMATCH",
    });
  });

  it("rejects SVG and HTML even when labelled as images", async () => {
    for (const declared of ["image/svg+xml", "image/png", null]) {
      await expect(saveUploadedImage(SVG_TEXT, declared)).rejects.toMatchObject({
        code: "UNSUPPORTED_TYPE",
        status: 415,
      });
      await expect(saveUploadedImage(HTML_TEXT, declared)).rejects.toMatchObject({
        code: "UNSUPPORTED_TYPE",
        status: 415,
      });
    }
  });

  it("rejects empty and oversized files", async () => {
    await expect(saveUploadedImage(new Uint8Array(), "image/png")).rejects.toMatchObject({
      code: "EMPTY_FILE",
      status: 400,
    });
    await expect(
      saveUploadedImage(bytesWithPngHeader(MAX_UPLOAD_BYTES + 1), "image/png"),
    ).rejects.toMatchObject({ code: "FILE_TOO_LARGE", status: 413 });
  });

  it("returns null for a valid key whose file does not exist", async () => {
    const missing = await readUploadedImage("ffffffffffffffffffffffffffffffff.png");
    expect(missing).toBeNull();
  });

  it("throws for traversal keys when reading", async () => {
    await expect(readUploadedImage("../.env")).rejects.toMatchObject({ code: "INVALID_KEY" });
  });
});
