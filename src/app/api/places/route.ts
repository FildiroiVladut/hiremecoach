import { searchPlaces } from "@/lib/geo/places";

/** Suggestions for the location field: GET /api/places?q=bucuresti */
export function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json(searchPlaces(q.slice(0, 80)), {
    headers: { "Cache-Control": "public, max-age=86400" },
  });
}
