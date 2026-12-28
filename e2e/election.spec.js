import { actAs, commitAs, expect, finish, notice, pickAndSeal, revealAs, startReveal, test } from "./fixtures.js";

const openChecks = (page) => page.getByText("Rejection checks (demo)").click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("full election: commit, reveal, finish, correct result and audit trail", async ({ page }) => {
  await commitAs(page, "Voter 1", "Alice");
  await commitAs(page, "Voter 2", "Bob");
  await commitAs(page, "Voter 3", "Alice");
  await expect(page.getByText("Hidden while voting is open")).toBeVisible();
  await expect(page.locator("tbody tr").getByText("hidden", { exact: true })).toHaveCount(3);

  await startReveal(page);
  for (const voter of ["Voter 1", "Voter 2", "Voter 3"]) await revealAs(page, voter);
  await finish(page);

  const bars = page.locator(".bars li");
  await expect(bars.nth(0)).toContainText("Alice ★");
  await expect(bars.nth(0)).toContainText("2 votes");
  await expect(bars.nth(1)).toContainText("1 vote");
  await expect(bars.nth(2)).toContainText("0 votes");
  await expect(page.getByText("✓ matches")).toHaveCount(3);
  await expect(page.getByText("✓ The published voter list rebuilds")).toBeVisible();
  await expect(page.getByText("✓ The published voter list length matches")).toBeVisible();
  await expect(page.getByText("✓ Recount from events matches")).toBeVisible();
});

test("an address outside the voter list is rejected", async ({ page }) => {
  await actAs(page, "Outsider");
  await expect(page.getByText("Not registered", { exact: true })).toBeVisible();
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText("not on the voter list");
});

test("a second vote is rejected", async ({ page }) => {
  await commitAs(page, "Voter 1", "Alice");
  await openChecks(page);
  await page.getByRole("button", { name: "Try to vote a second time" }).click();
  await expect(notice(page)).toContainText("already voted");
});

test("a reveal with a wrong secret is rejected, the right one still counts", async ({ page }) => {
  await commitAs(page, "Voter 1", "Alice");
  await startReveal(page);
  await actAs(page, "Voter 1");
  await openChecks(page);
  await page.getByRole("button", { name: "Reveal with a wrong secret" }).click();
  await expect(notice(page)).toContainText("do not match the sealed vote");
  await revealAs(page, "Voter 1");
});

test("a selected candidate does not carry over to another account (M3 bug)", async ({ page }) => {
  await actAs(page, "Voter 1");
  await page.getByRole("radio", { name: "Bob" }).check();
  await actAs(page, "Voter 2");
  await expect(page.getByRole("radio", { name: "Bob" })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Seal my vote" })).toBeDisabled();
});

test("a vote that is not revealed is reported as not counted", async ({ page }) => {
  await commitAs(page, "Voter 1", "Alice");
  await commitAs(page, "Voter 2", "Bob");
  await startReveal(page);
  await revealAs(page, "Voter 1");
  await finish(page);
  await expect(page.getByText("1 counted · 1 sealed vote not revealed (not counted)")).toBeVisible();
  await actAs(page, "Voter 2");
  await expect(page.getByText("was not revealed in time, so it was not counted")).toBeVisible();
});

test("an observer without an account sees results and audit trail", async ({ page, context }) => {
  await commitAs(page, "Voter 1", "Carol");
  await startReveal(page);
  await revealAs(page, "Voter 1");

  const observer = await context.newPage();
  await observer.goto("/");
  await expect(observer.getByText("Connect to take part")).toBeVisible();
  await expect(observer.locator(".bars li").nth(2)).toContainText("1 vote");
  await expect(observer.getByText("✓ matches")).toHaveCount(1);
});
