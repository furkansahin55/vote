import { connectWallet, expect, installWallet, notice, pickAndSeal, rpc, setWallet, test, walletCalls } from "./fixtures.js";

const WRONG_NETWORK = "Your wallet is on a different network";
let accounts;

test.beforeEach(async ({ page }) => {
  accounts = await rpc("eth_accounts");
  await installWallet(page, [accounts[1]]);
  await page.goto("/");
  await connectWallet(page);
});

const switchNetwork = (page, chainId) => setWallet(page, { chainId }, "chainChanged", chainId);
const switchAccount = (page, account) =>
  setWallet(page, { accounts: [account] }, "accountsChanged", [account]);
const showsAccount = (page, account) =>
  expect(page.locator(".account code")).toHaveAttribute("title", new RegExp(account, "i"));

test("a voter connects a wallet and commits", async ({ page }) => {
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText("Your vote is sealed.");
  expect(await walletCalls(page, "eth_sendTransaction")).toBe(1);
});

test("a transaction cancelled in the wallet is explained and can be repeated", async ({ page }) => {
  await setWallet(page, { reject: true });
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toHaveText("You cancelled the transaction in your wallet.");
  await setWallet(page, { reject: false });
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText("Your vote is sealed.");
});

test("a nonce error after a chain restart is explained", async ({ page }) => {
  await setWallet(page, { fail: "Nonce too high. Expected nonce to be 0 but got 5." });
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText("history is out of date");
});

test("a wrong network blocks transactions until the wallet switches back", async ({ page }) => {
  await switchNetwork(page, "0x1");
  await expect(notice(page)).toContainText(WRONG_NETWORK);
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText(WRONG_NETWORK);
  expect(await walletCalls(page, "eth_sendTransaction")).toBe(0);

  await switchNetwork(page, "0x7a69");
  await expect(notice(page)).toHaveCount(0);
  await pickAndSeal(page, "Alice");
  await expect(notice(page)).toContainText("Your vote is sealed.");
  expect(await walletCalls(page, "eth_requestAccounts")).toBe(1);
});

test("the page follows an account switch without a new connection prompt", async ({ page }) => {
  await switchAccount(page, accounts[2]);
  await showsAccount(page, accounts[2]);
  expect(await walletCalls(page, "eth_requestAccounts")).toBe(1);
  await pickAndSeal(page, "Bob");
  await expect(notice(page)).toContainText("Your vote is sealed.");
});

test("D5: the network warning stays after an account switch", async ({ page }) => {
  await switchNetwork(page, "0x1");
  await expect(notice(page)).toContainText(WRONG_NETWORK);
  await switchAccount(page, accounts[2]);
  await showsAccount(page, accounts[2]);
  await expect(page.getByRole("radio", { name: "Bob" })).toBeVisible();
  await page.waitForTimeout(500); // D5 cleared the warning just after the switch
  await expect(notice(page)).toContainText(WRONG_NETWORK);

  await switchNetwork(page, "0x7a69");
  await expect(notice(page)).toHaveCount(0);
});
