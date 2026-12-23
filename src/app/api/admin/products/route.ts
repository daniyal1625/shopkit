import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/guard";
import { jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import {
  AdminProductError,
  createProduct,
} from "@/lib/admin/products";
import { productCreateSchema } from "@/lib/validation";
import { pgErrorCode } from "@/lib/pg-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isFkViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23503";
}

export async function POST(request: NextRequest) {
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-write", 120, 60 * 1000);
  if (limited) return limited;

  const body = await parseJsonSafely(request);
  const parsed = productCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the product fields.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const { price, ...rest } = parsed.data;
    const product = await createProduct({ ...rest, priceMinor: price });
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    if (isFkViolation(error)) {
      return jsonError("The selected category no longer exists.", 400, {
        code: "INVALID_CATEGORY",
      });
    }
    console.error("Admin product create failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not create the product.", 500);
  }
}
