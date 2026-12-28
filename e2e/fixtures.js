import { test as base, expect } from "@playwright/test";

const RPC = "http://127.0.0.1:8545";

export async function rpc(method, params = []) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

export const test = base.extend({
  chain: [
    async ({}, use) => {
      const id = await rpc("evm_snapshot");
      await use();
      await rpc("evm_revert", [id]);
    },
    { auto: true },
  ],
});

export async function actAs(page, label) {
  const select = page.getByLabel("Local test account");
  const option = select.locator("option", { hasText: label });
  await expect(option).toHaveCount(1);
  await select.selectOption(await option.getAttribute("value"));
  await expect(page.locator(".account code")).toContainText(label);
}

export async function installWallet(page, accounts) {
  await page.addInitScript(
    ({ accounts, RPC }) => {
      const handlers = {};
      const w = (window.__wallet = {
        accounts,
        chainId: "0x7a69",
        reject: false,
        fail: null,
        calls: [],
        emit: (event, arg) => (handlers[event] ?? []).forEach((f) => f(arg)),
      });
      window.ethereum = {
        on: (event, f) => (handlers[event] ??= []).push(f),
        removeListener: (event, f) => {
          handlers[event] = (handlers[event] ?? []).filter((g) => g !== f);
        },
        async request({ method, params = [] }) {
          w.calls.push(method);
          if (method === "eth_requestAccounts" || method === "eth_accounts") return w.accounts;
          if (method === "eth_chainId") return w.chainId;
          if (method === "eth_sendTransaction") {
            if (w.reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
            if (w.fail) throw Object.assign(new Error(w.fail), { code: -32603 });
          }
          const res = await fetch(RPC, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          });
          const body = await res.json();
          if (body.error) throw Object.assign(new Error(body.error.message), body.error);
          return body.result;
        },
      };
    },
    { accounts, RPC },
  );
}

export async function connectWallet(page) {
  await page.getByRole("button", { name: "Connect MetaMask" }).click();
  await expect(page.getByText("Registered voter", { exact: true })).toBeVisible();
}

export const setWallet = (page, changes, event, arg) =>
  page.evaluate(
    ([changes, event, arg]) => {
      Object.assign(window.__wallet, changes);
      if (event) window.__wallet.emit(event, arg);
    },
    [changes, event, arg],
  );

export const walletCalls = (page, method) =>
  page.evaluate((m) => window.__wallet.calls.filter((c) => c === m).length, method);

export const notice = (page) => page.locator(".notice");

export async function pickAndSeal(page, candidate) {
  await page.getByRole("radio", { name: candidate }).check();
  await page.getByRole("button", { name: "Seal my vote" }).click();
}

export async function commitAs(page, label, candidate) {
  await actAs(page, label);
  await pickAndSeal(page, candidate);
  await expect(notice(page)).toContainText("Your vote is sealed.");
}

export async function revealAs(page, label) {
  await actAs(page, label);
  await page.getByRole("button", { name: "Reveal my vote" }).click();
  await expect(notice(page)).toContainText("was verified and counted");
}

export async function startReveal(page) {
  await actAs(page, "Admin");
  await page.getByRole("button", { name: "Close voting & start reveal" }).click();
  await expect(notice(page)).toContainText("Voters can now reveal");
}

export async function finish(page) {
  await actAs(page, "Admin");
  await page.getByRole("button", { name: "Finish election" }).click();
  await expect(notice(page)).toContainText("Results are final");
}

export { expect };
