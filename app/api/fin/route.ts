/**
 * Optional language understanding for Fin, using Claude.
 *
 * Off unless ANTHROPIC_API_KEY is set on the server (never NEXT_PUBLIC_). The browser only
 * calls this when the user has turned on "Use Claude to understand messages" in Settings.
 * It receives the message plus an aggregated summary (no transaction list, no names of
 * household members), and returns *intents* only. The browser turns them into proposals
 * with the same local rules as the offline engine, so nothing changes without the user
 * pressing Confirm.
 */
import Anthropic from "@anthropic-ai/sdk";
import { connection } from "next/server";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CATEGORY_IDS, ReplySchema, type FinAIResponse } from "@/lib/fin/ai-schema";


const SYSTEM = `You are Fin, the assistant inside "sorted.", a personal finance organiser for people in the UAE.
Turn the user's message into structured intents. You never change data yourself: the app shows each intent to the user as a proposal they must confirm.

Rules:
- Amounts are AED. Never output negative or zero amounts; if the user gives one, use type "unknown" and say amounts must be positive.
- "Hi Fin" / "Hey Fin" is only the wake word.
- Spending ("paid", "spent", "bought", card alerts that say debited/used) is "expense". Money arriving is "income".
- A pasted bank SMS or notification with several transactions becomes one intent per transaction. Ignore OTP messages and available-balance figures.
- If spending matches one of the user's unpaid bills, still use "expense"; the app matches it to the bill to avoid double counting.
- "Save X by <month>" is "save_goal" with by_date the last day of that month (next occurrence after today).
- "Can I afford X" is "afford". "My salary is X" is "set_income". "Set dining budget to X" is "budget".
- "How am I doing" is "status"; "review my spending" is "budget_review"; "what's due" or "reminders" is "nudges".
- Choose categories from the list given. Subscriptions like Netflix, Spotify, OSN, Shahid, iCloud are "subscriptions".
- Dates are YYYY-MM-DD in Asia/Dubai. Use today's date when none is given.
- Keep the reply short. Do not give investment, tax or legal advice.`;

function client(): Anthropic | null {
  return process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
}

export async function GET() {
  // Read the environment at request time, not at build time.
  await connection();
  return Response.json({ enabled: Boolean(process.env.ANTHROPIC_API_KEY) });
}

export async function POST(req: Request) {
  const anthropic = client();
  if (!anthropic) return Response.json({ error: "Fin's AI mode isn't configured on this server." }, { status: 503 });

  let body: { message?: unknown; today?: unknown; context?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.slice(0, 4000) : "";
  const today = typeof body.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
  if (!message.trim()) return Response.json({ error: "Say something for Fin to read." }, { status: 400 });
  const context = JSON.stringify(body.context ?? {}).slice(0, 6000);

  try {
    const response = await anthropic.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(ReplySchema) },
      messages: [
        {
          role: "user",
          content: `Today: ${today}\nCategories: ${CATEGORY_IDS.join(", ")}\nUser's plan summary (aggregated): ${context}\n\n<message>\n${message}\n</message>`,
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      return Response.json({ reply: "I can't help with that one. I can log spending, plan savings or check your budget.", intents: [] } satisfies FinAIResponse);
    }
    const parsed = response.parsed_output;
    if (!parsed) return Response.json({ error: "Fin couldn't read that. Try rephrasing." }, { status: 502 });
    return Response.json(parsed satisfies FinAIResponse);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return Response.json({ error: "Fin is busy. Try again in a moment." }, { status: 429 });
    if (err instanceof Anthropic.APIError) return Response.json({ error: `AI service error (${err.status ?? "network"}). Fin used offline understanding instead.` }, { status: 502 });
    return Response.json({ error: "Fin couldn't reach the AI service." }, { status: 502 });
  }
}
