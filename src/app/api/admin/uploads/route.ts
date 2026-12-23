import { NextResponse, type NextRequest } from "next/server";
import { jsonError, rateLimitRequest } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/guard";
import {
  MAX_UPLOAD_BYTES,
  UploadError,
  saveUploadedImage,
} from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

export async function POST(request: NextRequest) {
  // Authorization is checked before touching the multipart body.
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-upload", 30, 10 * 60 * 1000);
  if (limited) return limited;

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES
  ) {
    return jsonError("Images must be 3 MB or smaller.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Send the image as multipart/form-data.", 400);
  }

  const entry = form.get("file");
  if (!entry || typeof entry === "string") {
    return jsonError("Choose an image file to upload.", 400);
  }
  const file = entry as File;
  if (file.size === 0) return jsonError("The uploaded file is empty.", 400);
  if (file.size > MAX_UPLOAD_BYTES) {
    return jsonError("Images must be 3 MB or smaller.", 413);
  }

  try {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const saved = await saveUploadedImage(buffer, file.type || null);
    return NextResponse.json(
      { url: saved.url, key: saved.key, mime: saved.mime, size: saved.size },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof UploadError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("Admin upload failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not store the uploaded image.", 500);
  }
}
