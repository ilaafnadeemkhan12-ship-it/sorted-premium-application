import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const TODAY = "2026-12-17";

async function startDemo(page: Page) {
  await page.goto(`/welcome?today=${TODAY}`);
  await page.getByRole("button", { name: "Explore a sample plan first" }).click();
  await expect(page.getByRole("heading", { name: "Can I afford it?" })).toBeVisible();
}

const fin = (page: Page) => page.getByRole("dialog", { name: "Fin" });
const hero = (page: Page) => page.locator("section.hero");

async function say(page: Page, text: string) {
  await fin(page).getByLabel("Message Fin").fill(text);
  await fin(page).getByRole("button", { name: "Send" }).click();
}

test("Hi Fin, add 100 aed paid for netflix subscription → confirm → plan updates", async ({ page }) => {
  await startDemo(page);
  await expect(hero(page)).toContainText("AED 1,000");
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await say(page, "Hi fin, can you add 100 aed paid for netflix subscription");
  const card = fin(page).getByTestId("fin-proposal").first();
  await expect(card).toContainText("Record AED 100 · Netflix subscription");
  await expect(card).toContainText("Leaves AED 900 to spend");
  // Nothing changes before confirming.
  await expect(hero(page)).toContainText("AED 1,000");
  await card.getByRole("button", { name: "Add expense" }).click();
  await expect(card).toContainText("Done");
  // Offer to track it monthly.
  const bill = fin(page).getByTestId("fin-proposal").nth(1);
  await bill.getByRole("button", { name: "Add monthly bill" }).click();
  await page.keyboard.press("Escape");
  await expect(hero(page)).toContainText("AED 900");
  await page.goto("/money");
  await expect(page.locator("#main")).toContainText("Netflix subscription");
  // Persisted across reload.
  await page.reload();
  await expect(page.locator("#main")).toContainText("Netflix subscription");
});

test("savings plan: save 10,000 by Feb creates a goal with a per-payday amount", async ({ page }) => {
  await startDemo(page);
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await say(page, "Hi Fin, I want to save 10,000 by Feb");
  await expect(fin(page)).toContainText("AED 3,333.34 from each of your next 3 paydays");
  await fin(page).getByRole("button", { name: "Start this plan" }).click();
  await page.keyboard.press("Escape");
  await page.goto("/goals");
  await expect(page.locator("#main")).toContainText("Save AED 10,000");
});

test("pasting a DEWA SMS pays the bill instead of adding a second expense", async ({ page }) => {
  await startDemo(page);
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await say(page, "Your Cr Card XX1234 was used for AED 500.00 at DEWA on 17/12/2026. Avl Cr. limit AED 12,000.00");
  const card = fin(page).getByTestId("fin-proposal").first();
  await expect(card).toContainText("Mark DEWA electricity & water as paid");
  await card.getByRole("button", { name: "Mark paid" }).click();
  await page.keyboard.press("Escape");
  // Paid bill: actual −500, bills −500 → available unchanged.
  await expect(hero(page)).toContainText("AED 1,000");
  await page.goto("/money");
  await expect(page.locator(".breakdown").first()).toContainText("AED 5,500.00");
  await expect(page.locator(".breakdown").first()).toContainText("−AED 2,700.00");
});

test("wake word: saying “Hi Fin …” opens Fin and answers (simulated speech)", async ({ page }) => {
  // Fake the browser speech API: the first recognition session "hears" a phrase.
  await page.addInitScript(() => {
    let sessions = 0;
    class FakeRecognition {
      lang = ""; continuous = false; interimResults = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        const n = ++sessions;
        setTimeout(() => {
          if (n === 1) this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: "hi fin how am I doing" }], { isFinal: true })] });
        }, 300);
      }
      stop() { setTimeout(() => this.onend?.(), 10); }
      abort() {}
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
    (window as unknown as Record<string, unknown>).speechSynthesis = { speak() {}, cancel() {} };
    (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = class { constructor(public text: string) {} };
  });
  await startDemo(page);
  await page.goto("/settings");
  await page.getByLabel(/Allow voice/).check();
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await fin(page).getByLabel(/Listen for “Hi Fin”/).check();
  await expect(fin(page)).toContainText("You have AED 1,000 to spend until payday");
});

test("voice controls stay off without consent", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).SpeechRecognition = class { start() {} stop() {} abort() {} };
  });
  await startDemo(page);
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await expect(fin(page).getByLabel(/Listen for “Hi Fin”/)).toBeDisabled();
});

test("Fin panel and budgets card have no serious accessibility violations", async ({ page }) => {
  await startDemo(page);
  await page.goto("/money");
  await expect(page.getByRole("heading", { name: /Budgets/ })).toBeVisible();
  await page.getByRole("button", { name: /Open Fin/ }).click();
  await say(page, "add 45 aed for lunch");
  await expect(fin(page).getByTestId("fin-proposal")).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
