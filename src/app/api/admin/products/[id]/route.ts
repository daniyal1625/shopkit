import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/guard";
import { jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import {
  AdminProductError,
  deleteOrArchiveProduct,
  updateProduct,
} from "@/lib/admin/products";
import { isUuid } from "@/lib/ids";
import { productUpdateSchema } from "@/lib/validation";
import { pgErrorCode } from "@/lib/pg-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

function isFkViolation(error: unknown): boolean {
  return pgErrorCode(error) === "23503";
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-write", 120, 60 * 1000);
  if (limited) return limited;

  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Product not found.", 404);

  const body = await parseJsonSafely(request);
  const parsed = productUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the product fields.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const { price, ...rest } = parsed.data;
    const product = await updateProduct(id, { ...rest, priceMinor: price });
    return NextResponse.json({ product });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    if (isFkViolation(error)) {
      return jsonError("The selected category no longer exists.", 400, {
        code: "INVALID_CATEGORY",
      });
    }
    console.error("Admin product update failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not update the product.", 500);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-write", 120, 60 * 1000);
  if (limited) return limited;

  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Product not found.", 404);

  try {
    const result = await deleteOrArchiveProduct(id);
    return NextResponse.json({
      ok: true,
      mode: result.mode,
      message:
        result.mode === "archived"
          ? "Product has order history, so it was archived instead of deleted."
          : "Product deleted.",
    });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("Admin product delete failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not delete the product.", 500);
  }
}
