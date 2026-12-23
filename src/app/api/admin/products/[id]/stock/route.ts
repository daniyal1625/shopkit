import { NextResponse, type NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/auth/guard";
import { jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import { AdminProductError, adjustProductStock } from "@/lib/admin/products";
import { isUuid } from "@/lib/ids";
import { stockAdjustmentSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-write", 120, 60 * 1000);
  if (limited) return limited;

  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Product not found.", 404);

  const body = await parseJsonSafely(request);
  const parsed = stockAdjustmentSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the stock adjustment.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const product = await adjustProductStock(id, parsed.data.delta, parsed.data.reason);
    return NextResponse.json({ product });
  } catch (error) {
    if (error instanceof AdminProductError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("Admin stock adjustment failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not adjust stock.", 500);
  }
}
