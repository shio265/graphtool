import { isIOSUserAgent } from "@/src/lib/graphtool/ios";

export function GET(request: Request) {
  const isIOS = isIOSUserAgent(request.headers.get("user-agent") ?? "");
  return Response.json({ isIOS }, {
    headers: { "Cache-Control": "private, no-store", Vary: "User-Agent" },
  });
}
