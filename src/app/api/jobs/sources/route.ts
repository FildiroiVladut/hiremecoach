import { sourceStates } from "@/lib/jobs/sourceStatus";

/** Health line per source: connected or not, today's calls, the last error. No keys. */
export async function GET() {
  return Response.json(await sourceStates(process.env));
}
