import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const TODAY = "2026-12-17"; // fixed Dubai date so numbers are deterministic
const ROUTES = ["/", "/money", "/goals", "/life", "/owed", "/wishlist", "/household", "/settings", "/brand"];

async function startDemo(page: Page) {
  await page.goto(`/welcome?today=${TODAY}`);
  await page.getByRole("button", { name: "Explore a sample plan first" }).click();
  await expect(page.getByRole("heading", { name: "Can I afford it?" })).toBeVisible();
}

const hero = (page: Page) => page.locator("section.hero");
const answer = (page: Page) => page.locator(".afford-answer");
const price = (page: Page) => page.getByLabel("Price");

test("brief numbers: 6000 − 1500 − 3200 − 300 = 1000; 250 → 750 (57.69/day); 1200 → 200 short", async ({ page }) => {
  await startDemo(page);
  await expect(hero(page)).toContainText("AED 1,000");
  await expect(hero(page)).toContainText("13 days");
  await price(page).fill("250");
  await expect(answer(page)).toContainText("AED 750.00 left");
  await expect(answer(page)).toContainText("AED 57.69");
  await price(page).fill("1200");
  await expect(answer(page)).toContainText("AED 200.00 short");
  // Previewing never changes records.
  await expect(hero(page)).toContainText("AED 1,000");
  await page.goto("/money");
  await expect(page.locator(".breakdown").first()).toContainText("AED 6,000.00");
  await expect(page.locator(".breakdown").first()).toContainText("−AED 3,200.00");
  await expect(page.locator(".breakdown").first()).toContainText("−AED 300.00");
});

test("onboarding from scratch reaches the same plan", async ({ page }) => {
  await page.goto(`/welcome?today=${TODAY}`);
  await page.getByRole("button", { name: "Start my plan" }).click();
  await page.getByLabel("Current balance").fill("6000");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Protected cash").fill("1500");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Next salary date").fill("2026-12-30");
  await page.getByRole("button", { name: "Continue" }).click();
  for (const [name, amount] of [["Rent", "2700"], ["DEWA", "500"]]) {
    await page.getByRole("button", { name: "Add a commitment" }).click();
    await page.getByLabel("Name").last().fill(name);
    await page.getByLabel("Amount").last().fill(amount);
  }
  await expect(page.locator(".notice")).toContainText("AED 1,300");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(hero(page)).toContainText("AED 1,300");
  await expect(hero(page)).toContainText("AED 100.00 a day");
});

test("negative and malformed input is refused with a gentle message", async ({ page }) => {
  await startDemo(page);
  await price(page).fill("-50");
  await expect(answer(page)).toContainText("can't be negative");
  await price(page).fill("1.005");
  await expect(answer(page)).toContainText("two decimal places");
});

test("paying a bill is atomic, can't be duplicated, and can be undone", async ({ page }) => {
  await startDemo(page);
  await page.goto("/money");
  const rent = page.locator("li.item", { hasText: "Rent cheque 2 of 4" }).first();
  await rent.getByRole("button", { name: "Mark paid" }).click();
  const breakdown = page.locator(".breakdown").first();
  await expect(breakdown).toContainText("AED 3,300.00"); // actual cash 6000 − 2700
  await expect(breakdown).toContainText("−AED 500.00"); // only DEWA left before payday
  await expect(hero(page)).toContainText("AED 1,000"); // available unchanged: no double deduction
  await expect(page.locator("li.item", { hasText: "Rent cheque 2 of 4" }).filter({ hasText: "Paid" })).toHaveCount(1);
  // The next cheque in the series is scheduled 3 months later, unpaid.
  await page.getByLabel("Month").selectOption("2027-03");
  await expect(page.locator("li.item", { hasText: "Rent cheque" })).toContainText("2 left");
  await page.getByLabel("Month").selectOption("2026-12");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(breakdown).toContainText("AED 6,000.00");
});

test("data persists across reloads and month rollover keeps the ledger by month", async ({ page }) => {
  await startDemo(page);
  await page.getByRole("button", { name: "Quick add" }).click();
  await page.getByRole("button", { name: "Add: Spent something" }).click();
  await page.getByLabel("Amount").fill("42.50");
  await page.getByLabel("Description").fill("Shawarma night");
  await page.getByRole("button", { name: "Record expense" }).click();
  await expect(hero(page)).toContainText("AED 957.50");
  await page.reload();
  await expect(hero(page)).toContainText("AED 957.50");
  await page.goto("/money");
  await expect(page.getByText("Shawarma night")).toBeVisible();
  await page.getByLabel("Month").selectOption("2027-01");
  await expect(page.getByText("No transactions this month")).toBeVisible();
});

test("an expired plan asks for a new payday", async ({ page }) => {
  await startDemo(page);
  await page.evaluate(() => sessionStorage.setItem("sorted.today", "2026-12-30"));
  await page.reload();
  await expect(hero(page)).toContainText("Your payday has passed");
  await price(page).fill("10");
  await expect(answer(page)).toContainText("Your plan has ended");
});

test("theme switches live across the app", async ({ page }) => {
  await startDemo(page);
  await page.goto("/brand");
  await page.getByRole("button", { name: "Forest & mint" }).click();
  const ink = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ink").trim());
  expect(ink).toBe("#133e37");
});

test("reminders and household invites require consent", async ({ page }) => {
  await startDemo(page);
  await page.goto("/life");
  await expect(page.getByText("Reminders are off")).toBeVisible();
  await expect(page.getByRole("button", { name: /Turn on reminder for/ }).first()).toBeDisabled();
  await page.goto("/settings");
  await page.getByLabel("Allow reminders").check();
  await page.goto("/life");
  await page.getByRole("button", { name: /Turn on reminder for Renew car insurance/ }).click();
  await expect(page.getByRole("button", { name: /Turn off reminder for Renew car insurance/ })).toBeVisible();
});

test("delete everything wipes local data", async ({ page }) => {
  await startDemo(page);
  await page.goto("/settings");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete everything" }).click();
  await expect(page.getByRole("button", { name: "Start my plan" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("sorted.v1"))).toBeNull();
});

test("no horizontal overflow and no serious accessibility violations on any screen", async ({ page }) => {
  await startDemo(page);
  for (const route of ROUTES) {
    await page.goto(route);
    await page.locator("main h1").first().waitFor();
    await page.waitForTimeout(400); // let entrance animation settle before contrast checks
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${route} overflows horizontally`).toBeLessThanOrEqual(0);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => `${route}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([]);
  }
});

test("keyboard: skip link and dialogs work without a mouse", async ({ page }) => {
  await startDemo(page);
  await page.reload();
  await expect(hero(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.getByRole("button", { name: "Quick add" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Quick add" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
