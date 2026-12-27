export function GET(request: Request) {
  const platform = request.headers.get("sec-ch-ua-platform");
  const version = request.headers.get("sec-ch-ua-platform-version");
  const match = platform === '"Android"' && version?.match(/^"(\d+)(?:\.\d+)*"$/);
  return Response.json({ major: match ? Number(match[1]) : null }, {
    headers: { "Cache-Control": "private, no-store", Vary: "Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version" },
  });
}
