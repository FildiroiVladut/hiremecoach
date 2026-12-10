import "server-only";
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";

const SYSTEM = `You rewrite one CV bullet so it reads stronger. Rules:
- Keep every fact, number, name and claim exactly; add nothing that is not in the bullet.
- Start with a past-tense action verb; no "I", no filler adjectives.
- Same language as the bullet; at most 160 characters.
Reply with the rewritten bullet only.`;

/**
 * "Polish wording": one alternative for one bullet. Only the bullet's text is
 * sent, never the profile. The person accepts or rejects it; nothing applies by itself.
 */
export async function polishBullet(text: string): Promise<string | null> {
  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: SYSTEM,
    messages: [{ role: "user", content: text }],
  });
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
  const out = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim().replace(/^["„“]|["”]$/g, "");
  return out && out !== text ? out.slice(0, 220) : null;
}
