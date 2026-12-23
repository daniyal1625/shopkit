import { NextResponse, type NextRequest } from "next/server";
import { jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import { requireAdminApi } from "@/lib/auth/guard";
import {
  OrderActionError,
  applyAdminOrderAction,
} from "@/lib/orders/admin";
import { InvalidOrderTransitionError } from "@/lib/orders/state-machine";
import { isUuid } from "@/lib/ids";
import { orderActionSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const guard = await requireAdminApi(request);
  if (!guard.ok) return guard.response;
  const limited = rateLimitRequest(request, "admin-write", 120, 60 * 1000);
  if (limited) return limited;

  const { id } = await context.params;
  if (!isUuid(id)) return jsonError("Order not found.", 404);

  const body = await parseJsonSafely(request);
  const parsed = orderActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Unknown order action.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const order = await applyAdminOrderAction(id, parsed.data.action);
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    if (error instanceof InvalidOrderTransitionError) {
      return jsonError(error.message, 409, { code: error.code });
    }
    if (error instanceof OrderActionError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("Admin order transition failed", error instanceof Error ? error.message : "unknown");
    return jsonError("Could not update the order.", 500);
  }
}
