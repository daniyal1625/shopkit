import { NextResponse, type NextRequest } from "next/server";
import { isSameOrigin, jsonError, parseJsonSafely, rateLimitRequest } from "@/lib/api";
import { getAppUrl } from "@/lib/env";
import { getMockSessionWithOrder } from "@/lib/orders/queries";
import { getMockPaymentProvider } from "@/lib/payments";
import { MockPaymentError } from "@/lib/payments/mock-provider";
import { mockPaySchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ sessionId: string }> };

/**
 * Mock PSP "process payment" endpoint. It receives mock card fields, decides a
 * test outcome, and delivers a signed event to the storefront webhook. Card
 * fields are validated in memory only — they are never stored or logged.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const limited = rateLimitRequest(request, "mock-pay", 40, 60 * 1000);
  if (limited) return limited;
  if (!isSameOrigin(request)) return jsonError("Cross-origin request rejected.", 403);

  const { sessionId } = await context.params;
  const body = await parseJsonSafely(request);
  const action =
    body && typeof body === "object" && "action" in body
      ? (body as { action?: unknown }).action
      : undefined;

  const provider = getMockPaymentProvider();
  try {
    if (action === "pay") {
      const parsed = mockPaySchema.safeParse(body);
      if (!parsed.success) {
        return jsonError("Check the demo card details and try again.", 400, {
          fieldErrors: parsed.error.flatten().fieldErrors,
        });
      }
      await provider.simulatePayment(sessionId, parsed.data.cardNumber);
    } else if (action === "cancel") {
      await provider.simulateCancel(sessionId);
    } else if (action === "expire") {
      await provider.simulateExpiry(sessionId);
    } else {
      return jsonError("Unknown mock payment action.", 400);
    }

    const row = await getMockSessionWithOrder(sessionId);
    if (!row) return jsonError("Payment session not found.", 404);
    return NextResponse.json({
      ok: true,
      redirectUrl: getAppUrl(`/order/${row.order.publicToken}`),
    });
  } catch (error) {
    if (error instanceof MockPaymentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    console.error("Mock payment failed", error instanceof Error ? error.message : "unknown");
    return jsonError("The demo payment could not be completed. Please try again.", 500);
  }
}
