import { NextResponse, type NextRequest } from "next/server";
import { UploadError, readUploadedImage } from "@/lib/uploads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ key: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const { key } = await context.params;
  try {
    const file = await readUploadedImage(key);
    if (!file) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const body = new Uint8Array(file.data.byteLength);
    body.set(file.data);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Length": String(file.data.byteLength),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch (error) {
    if (error instanceof UploadError) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    console.error("Upload read failed", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
}
