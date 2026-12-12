import { getCvFile } from "@/lib/cvFiles";
import { getUserId } from "@/lib/session";

/** GET /api/cv/<id>: the person's own uploaded CV, as a download. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const userId = await getUserId();
  const file = userId ? await getCvFile(userId, id) : null;
  if (!file) return new Response("Nu există.", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
