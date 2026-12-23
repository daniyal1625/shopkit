import { NextResponse, type NextRequest } from "next/server";
import { getCartDetails, getCartItemsFromRequest } from "@/lib/cart";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const details = await getCartDetails(getCartItemsFromRequest(request));
  return NextResponse.json(details, { headers: { "Cache-Control": "no-store" } });
}
