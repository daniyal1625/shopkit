import { NextRequest } from "next/server";

export function getRequestCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (key !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

/** Builds a NextRequest with the given cookies, handy in tests and internal calls. */
export function makeRequest(
  url: string,
  options: {
    method?: string;
    cookies?: Record<string, string>;
    headers?: Record<string, string>;
    body?: BodyInit | null;
  } = {},
): NextRequest {
  const headers = new Headers(options.headers);
  if (options.cookies && Object.keys(options.cookies).length > 0) {
    headers.set(
      "cookie",
      Object.entries(options.cookies)
        .map(([key, value]) => `${key}=${value}`)
        .join("; "),
    );
  }
  return new NextRequest(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body,
  });
}
