// Deploys one election and writes its address + ABI for the frontend.
//
//   npx hardhat run scripts/deploy.js --network localhost
//
// Default demo setup (M1/M2 scenario): 3 candidates, Hardhat accounts #1-#3
// as registered voters, account #0 as admin. Account #4 is left unregistered
// so the demo can show that an outsider is rejected.
// Set VOTERS="0x..,0x.." to deploy with a custom voter list.
import { network, artifacts } from "hardhat";
import { mkdir, writeFile } from "node:fs/promises";
import { buildVoterTree } from "./lib/voterTree.js";

const CANDIDATES = (process.env.CANDIDATES ?? "Alice,Bob,Carol")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const { ethers, networkName } = await network.create();
const signers = await ethers.getSigners();
const admin = signers[0];
const voters = process.env.VOTERS
  ? process.env.VOTERS.split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : signers.slice(1, 4).map((s) => s.address);

const tree = buildVoterTree(voters);
const voting = await ethers.deployContract("Voting", [CANDIDATES, tree.root, voters.length], admin);
await voting.waitForDeployment();
const address = await voting.getAddress();
const { chainId } = await ethers.provider.getNetwork();
const { abi } = await artifacts.readArtifact("Voting");

const outDir = new URL("../frontend/src/generated/", import.meta.url);
await mkdir(outDir, { recursive: true });
await writeFile(
  new URL("deployment.json", outDir),
  JSON.stringify(
    {
      network: networkName,
      chainId: Number(chainId),
      address,
      deployBlock: voting.deploymentTransaction()?.blockNumber ?? 0,
      abi,
      voterTree: tree.dump(),
    },
    null,
    2,
  ),
);

console.log(`Voting deployed to ${address} on ${networkName} (chainId ${chainId})`);
console.log(`Admin:      ${admin.address}`);
console.log(`Candidates: ${CANDIDATES.join(", ")}`);
console.log(`Voters:     ${voters.join("\n            ")}`);
console.log(`Merkle root: ${tree.root}`);
console.log(`Voter count: ${voters.length}`);
console.log(`Outsider:   ${signers[4].address} (not registered)`);
console.log("Wrote frontend/src/generated/deployment.json");
