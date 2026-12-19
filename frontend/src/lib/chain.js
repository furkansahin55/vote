import { BrowserProvider, Contract, Interface, JsonRpcProvider } from "ethers";
import deployment from "../generated/deployment.json";

export { deployment };

export const RPC_URL = import.meta.env.VITE_RPC_URL ?? "http://127.0.0.1:8545";
export const IS_LOCAL_CHAIN = deployment.chainId === 31337;
export const iface = new Interface(deployment.abi);

/** Read-only connection. Observers need no wallet. */
export const readProvider = new JsonRpcProvider(RPC_URL, deployment.chainId, {
  staticNetwork: true,
  pollingInterval: 1000,
});

export const readContract = new Contract(deployment.address, deployment.abi, readProvider);

/**
 * Hardhat's local node keeps its default accounts unlocked, so in local demo
 * mode the page can sign with them directly (no MetaMask needed).
 * The roles match scripts/deploy.js.
 */
export const LOCAL_ROLES = ["Admin", "Voter 1", "Voter 2", "Voter 3", "Outsider"];

export async function localAccounts() {
  const accounts = await readProvider.send("eth_accounts", []);
  return accounts.slice(0, LOCAL_ROLES.length).map((address, i) => ({
    address,
    label: LOCAL_ROLES[i],
  }));
}

export async function localSigner(address) {
  return readProvider.getSigner(address);
}

/** Connect MetaMask (or any injected wallet) and make sure it is on the right chain. */
export async function walletSigner() {
  if (!window.ethereum) throw new Error("No browser wallet found. Install MetaMask.");
  const provider = new BrowserProvider(window.ethereum);
  await provider.send("eth_requestAccounts", []);

  const { chainId } = await provider.getNetwork();
  if (Number(chainId) !== deployment.chainId) {
    const hexId = "0x" + deployment.chainId.toString(16);
    try {
      await provider.send("wallet_switchEthereumChain", [{ chainId: hexId }]);
    } catch (e) {
      if (!IS_LOCAL_CHAIN) throw e;
      await provider.send("wallet_addEthereumChain", [
        {
          chainId: hexId,
          chainName: "Hardhat Local",
          rpcUrls: [RPC_URL],
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        },
      ]);
    }
    return new BrowserProvider(window.ethereum).getSigner();
  }
  return provider.getSigner();
}

/** Signer for an account MetaMask already authorised. Does not request accounts. */
export async function connectedWalletSigner(address) {
  return new BrowserProvider(window.ethereum).getSigner(address);
}

export function writeContract(signer) {
  return new Contract(deployment.address, deployment.abi, signer);
}

export const PHASES = ["Commit", "Reveal", "Finished"];

export const short = (addr) => (addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "");
