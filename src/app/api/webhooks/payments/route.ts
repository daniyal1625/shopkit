import { NextResponse, type NextRequest } from "next/server";
import { rateLimitRequest } from "@/lib/api";
import { reconcilePaymentEvent } from "@/lib/orders/payments";
import { getPaymentProvider, WebhookVerificationError } from "@/lib/payments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BYTES = 64 * 1024;

/**
 * Server-to-server payment webhook. No cookies or CSRF checks: authenticity
 * comes exclusively from the HMAC signature over the exact raw request body.
 */
export async function POST(request: NextRequest) {
  const limited = rateLimitRequest(request, "webhook", 120, 60 * 1000);
  if (limited) return limited;

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Could not read request body." }, { status: 400 });
  }
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }

  const signatureHeader = request.headers.get("x-shopkit-signature");
  let event;
  try {
    event = getPaymentProvider().verifyWebhook(rawBody, signatureHeader);
  } catch (error) {
    if (error instanceof WebhookVerificationError) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
    }
    console.error("Webhook verification error", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ error: "Webhook could not be verified." }, { status: 500 });
  }

  try {
    const result = await reconcilePaymentEvent(event, rawBody);
    return NextResponse.json({ received: true, ...result }, { status: 200 });
  } catch (error) {
    // Do not log raw payloads: they can contain customer email and address data.
    console.error(
      "Webhook reconciliation failed",
      JSON.stringify({
        eventId: event.id,
        type: event.type,
        message: error instanceof Error ? error.message : "unknown",
      }),
    );
    return NextResponse.json(
      { error: "Webhook could not be processed. Retry later." },
      { status: 500 },
    );
  }
}
