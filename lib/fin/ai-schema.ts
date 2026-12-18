/** Server-side schema for Fin's optional Claude mode. */
import { z } from "zod";
import { CATEGORIES } from "../types";

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [string, ...string[]];

export const FinIntentSchema = z.object({
  type: z.enum(["expense", "income", "bill", "pay_bill", "save_goal", "afford", "set_income", "budget", "status", "budget_review", "nudges", "help", "unknown"]),
  amount_aed: z.number().nullable().describe("Positive amount in AED, or null"),
  note: z.string().nullable().describe("Short merchant or description, e.g. 'Netflix subscription'"),
  category: z.enum(CATEGORY_IDS).nullable(),
  date: z.string().nullable().describe("YYYY-MM-DD when the money moved or the bill is due"),
  by_date: z.string().nullable().describe("YYYY-MM-DD deadline for save_goal"),
  every_months: z.number().int().nullable().describe("Repeat interval for bills, e.g. 1 for monthly"),
  query: z.string().nullable().describe("Bill name to look up for pay_bill"),
});

export const ReplySchema = z.object({
  reply: z.string().describe("One or two short, warm sentences. No promises that anything was saved."),
  intents: z.array(FinIntentSchema).max(10),
});

export type FinAIResponse = z.infer<typeof ReplySchema>;

