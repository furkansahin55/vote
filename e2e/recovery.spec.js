import { readFile } from "node:fs/promises";
import { actAs, commitAs, expect, notice, pickAndSeal, revealAs, rpc, startReveal, test } from "./fixtures.js";

const NOT_A_SECRET_FILE = "This file is not a vote secret file.";
const WRONG_SECRET = "0x" + "ab".repeat(32);

async function loseSecret(page) {
  await page.goto("/");
  await commitAs(page, "Voter 1", "Bob");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download secret file" }).click();
  const file = JSON.parse(await readFile(await (await download).path(), "utf8"));

  await startReveal(page);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await actAs(page, "Voter 1");
  await expect(page.getByText("This browser does not have your secret.")).toBeVisible();
  return file;
}

async function upload(page, content) {
  await page.locator("input[type=file]").setInputFiles({
    name: "vote-secret.json",
    mimeType: "application/json",
    buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
  });
}

test("a lost secret is restored from the downloaded file and the vote counts", async ({ page }) => {
  const file = await loseSecret(page);
  await upload(page, file);
  await expect(notice(page)).toContainText("Secret file loaded.");
  await revealAs(page, "Voter 1");
  await expect(page.locator(".bars li").nth(1)).toContainText("1 vote");
});

test("a secret file for another voter or another election is rejected", async ({ page }) => {
  const file = await loseSecret(page);
  const other = "0x" + "1".repeat(40);
  await upload(page, { ...file, voter: other });
  await expect(notice(page)).toContainText("belongs to a different voter address");
  await upload(page, { ...file, contract: other });
  await expect(notice(page)).toContainText("belongs to a different election");
});

test("an unreachable node is explained when a voter sends a vote", async ({ page }) => {
  await page.goto("/");
  await actAs(page, "Voter 1");
  await page.getByRole("radio", { name: "Bob" }).check();
  await page.route(/:8545/, (route) => route.abort());
  await page.getByRole("button", { name: "Seal my vote" }).click();
  await expect(notice(page)).toContainText("Cannot reach the blockchain node");
});

test("D1: a file that is not a secret file gets one clear message", async ({ page }) => {
  await loseSecret(page);
  for (const content of ["not json", "null", "[]", '{"candidate":-1,"secret":"' + WRONG_SECRET + '"}']) {
    await upload(page, content);
    await expect(notice(page), content).toHaveText(NOT_A_SECRET_FILE);
  }
});

test("D2: a file with a wrong secret is refused and the right file still works", async ({ page }) => {
  const file = await loseSecret(page);
  await upload(page, { ...file, secret: WRONG_SECRET });
  await expect(notice(page)).toHaveText("This secret does not match your sealed vote.");
  await expect(page.locator("input[type=file]")).toBeAttached();

  // The page must not trust the name in the file.
  await upload(page, { ...file, candidateName: "Carol" });
  await expect(page.getByText("Reveal your vote for Bob")).toBeVisible();
  await revealAs(page, "Voter 1");
});

test("D2: a saved secret that does not match the sealed vote counts as missing", async ({ page }) => {
  await page.goto("/");
  await commitAs(page, "Voter 1", "Bob");
  await startReveal(page);
  const file = await page.evaluate((wrong) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("sealed-vote:"));
    const saved = JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key, JSON.stringify({ ...saved, secret: wrong }));
    return saved;
  }, WRONG_SECRET);
  await page.reload();
  await actAs(page, "Voter 1");
  await expect(page.getByText("This browser does not have your secret.")).toBeVisible();
  await upload(page, file);
  await expect(notice(page)).toContainText("Secret file loaded.");
  await revealAs(page, "Voter 1");
});

test("D3: the secret survives closing the tab while the commit is pending", async ({ page, context }) => {
  await page.goto("/");
  await actAs(page, "Voter 1");
  await rpc("evm_setAutomine", [false]);
  try {
    await pickAndSeal(page, "Bob");
    await expect
      .poll(async () => (await rpc("eth_getBlockByNumber", ["pending", false])).transactions.length)
      .toBe(1);
    await page.close();
    await rpc("evm_mine");
  } finally {
    await rpc("evm_setAutomine", [true]);
  }

  const reopened = await context.newPage();
  await reopened.goto("/");
  await actAs(reopened, "Voter 1");
  await expect(reopened.getByText("✓ Your vote is sealed.")).toBeVisible();
  await expect(reopened.getByText("Your choice (stored only in this browser): Bob")).toBeVisible();
  await startReveal(reopened);
  await revealAs(reopened, "Voter 1");
});

test("D3: a rejected attempt never replaces the saved secret", async ({ page }) => {
  await page.goto("/");
  await commitAs(page, "Voter 1", "Bob");
  await page.getByText("Rejection checks (demo)").click();
  await page.getByRole("button", { name: "Try to vote a second time" }).click();
  await expect(notice(page)).toContainText("already voted");
  await page.reload();
  await startReveal(page);
  await revealAs(page, "Voter 1");
  await expect(page.locator(".bars li").nth(1)).toContainText("1 vote");
});

test("D4: a chain without the contract asks for a new deployment", async ({ page }) => {
  await page.goto("/");
  const address = await page.locator("footer code").first().innerText();
  await rpc("hardhat_setCode", [address, "0x"]);
  await page.reload();
  await expect(notice(page)).toContainText("No election found at this address. Run npm run deploy again.");
});

test("D6: selecting an account while the node is down shows a message", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByLabel("Local test account").locator("option", { hasText: "Voter 1" })).toHaveCount(1);
  await page.route(/:8545/, (route) => route.abort());
  await page.getByLabel("Local test account").selectOption({ index: 2 });
  await expect(notice(page)).toContainText("Cannot reach the blockchain node");
});
