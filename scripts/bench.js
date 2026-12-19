import { mkdir, writeFile } from "node:fs/promises";
import { network } from "hardhat";
import { buildVoterTree, proofFor } from "./lib/voterTree.js";

const CANDIDATES = ["Alice", "Bob", "Carol"];
const SIZES = [3, 50, 100, 200, 500, 1000, 2000];
const TX_GAS_CAP = 16777216;
const TX_GAS_CAP_LABEL = "exceeds tx gas cap (EIP-7825, 16,777,216)";

const { ethers } = await network.create();
const signers = await ethers.getSigners();
const voter = signers[1];

function randomCommitment() {
  return ethers.hexlify(ethers.randomBytes(32));
}

async function receiptGas(txPromise) {
  const tx = await txPromise;
  const receipt = await tx.wait();
  return receipt.gasUsed;
}

function mappingFailureLabel(err) {
  const message = err?.shortMessage ?? err?.message ?? String(err);
  if (/ran out of gas/i.test(message)) return TX_GAS_CAP_LABEL;
  return message;
}

function mappingNotes(errorsByN) {
  const notes = [];
  const n1000 = errorsByN[1000] ?? "";
  const n2000 = errorsByN[2000] ?? "";
  if (/ran out of gas|EIP-7825|16777216|16,777,216/i.test(n1000)) {
    notes.push("n = 1000 hits the EIP-7825 per-transaction gas cap (16,777,216).");
  }
  if (/initcode size limit/i.test(n2000)) {
    notes.push(
      "n = 2000 hits the EIP-3860 initcode size limit (49,152 bytes), because the constructor arguments alone are 2000 × 32 bytes.",
    );
  }
  notes.push("The labels are derived from the error message.");
  return notes;
}

const rows = [];
const mappingDeployErrors = {};

for (const n of SIZES) {
  const list = Array.from({ length: n - 1 }, () => ethers.Wallet.createRandom().address);
  list.splice(Math.floor(n / 2), 0, voter.address);

  const row = {
    n,
    "mapping deploy": "",
    "merkle deploy": "",
    "mapping commit": "",
    "merkle commit": "",
    "proof length": "",
  };

  try {
    const mapping = await ethers.deployContract("VotingMapping", [CANDIDATES, list]);
    await mapping.waitForDeployment();
    const mappingDeployTx = mapping.deploymentTransaction();
    const mappingDeployReceipt = await mappingDeployTx.wait();
    row["mapping deploy"] = mappingDeployReceipt.gasUsed.toString();

    row["mapping commit"] = (
      await receiptGas(mapping.connect(voter).commitVote(randomCommitment()))
    ).toString();
  } catch (err) {
    const message = err?.shortMessage ?? err?.message ?? String(err);
    const raw = err?.message ?? String(err);
    console.error(`mapping deploy failed at n=${n}: ${raw}`);
    mappingDeployErrors[n] = raw;
    if (!row["mapping deploy"]) {
      row["mapping deploy"] = mappingFailureLabel(err);
      row["mapping commit"] = "n/a (no deployment)";
    } else if (!row["mapping commit"]) {
      row["mapping commit"] = message;
    }
  }

  const tree = buildVoterTree(list);
  const merkle = await ethers.deployContract("Voting", [CANDIDATES, tree.root, n]);
  await merkle.waitForDeployment();
  const merkleDeployReceipt = await merkle.deploymentTransaction().wait();
  row["merkle deploy"] = merkleDeployReceipt.gasUsed.toString();

  const proof = proofFor(tree, voter.address);
  row["merkle commit"] = (
    await receiptGas(merkle.connect(voter).commitVote(randomCommitment(), proof))
  ).toString();
  row["proof length"] = String(proof.length);

  rows.push(row);
}

const gasLimit = (await ethers.provider.getBlock("latest")).gasLimit;
console.log(`Block gas limit: ${gasLimit}`);
console.table(rows);

const header = "| n | mapping deploy | merkle deploy | mapping commit | merkle commit | proof length |";
const sep = "| --- | --- | --- | --- | --- | --- |";
const body = rows
  .map(
    (r) =>
      `| ${r.n} | ${r["mapping deploy"]} | ${r["merkle deploy"]} | ${r["mapping commit"]} | ${r["merkle commit"]} | ${r["proof length"]} |`,
  )
  .join("\n");

function numeric(value) {
  return /^\d+$/.test(String(value)) ? Number(value) : null;
}

const mappingPoints = rows
  .map((r) => ({ n: r.n, gas: numeric(r["mapping deploy"]) }))
  .filter((p) => p.gas !== null);
const merklePoints = rows
  .map((r) => ({ proof: Number(r["proof length"]), gas: numeric(r["merkle commit"]) }))
  .filter((p) => p.gas !== null && Number.isFinite(p.proof));

const firstMap = mappingPoints[0];
const lastMap = mappingPoints[mappingPoints.length - 1];
const firstMerkle = merklePoints[0];
const lastMerkle = merklePoints[merklePoints.length - 1];
const perVoter =
  firstMap && lastMap && lastMap.n !== firstMap.n
    ? Math.round((lastMap.gas - firstMap.gas) / (lastMap.n - firstMap.n))
    : null;
const perProof =
  firstMerkle && lastMerkle && lastMerkle.proof !== firstMerkle.proof
    ? Math.round((lastMerkle.gas - firstMerkle.gas) / (lastMerkle.proof - firstMerkle.proof))
    : "n/a";
const baseDeploy =
  firstMap && perVoter !== null ? firstMap.gas - firstMap.n * perVoter : null;
const maxMappingVoters =
  baseDeploy !== null && perVoter
    ? Math.floor((TX_GAS_CAP - baseDeploy) / perVoter)
    : "n/a";

const markdown = `# Gas: Merkle whitelist vs mapping whitelist

Measured with \`npm run bench\` on Hardhat's in-process network.
Each row deploys one election with \`n\` voters and records one \`commitVote\` from a registered voter.
Block gas limit: ${gasLimit}.
Transaction gas cap (EIP-7825): ${TX_GAS_CAP}.

${header}
${sep}
${body}

Approximate cost: mapping deploy ~${perVoter ?? "n/a"} gas per extra voter; Merkle commit ~${perProof} gas per extra proof element.
Maximum mapping voter count: floor((${TX_GAS_CAP} - ${baseDeploy ?? "n/a"}) / ${perVoter ?? "n/a"}) = ${maxMappingVoters}.
Merkle deploy cost does not depend on n.

Notes
${mappingNotes(mappingDeployErrors).map((note) => `- ${note}`).join("\n")}
`;

await mkdir(new URL("../docs/", import.meta.url), { recursive: true });
await writeFile(new URL("../docs/gas-merkle-vs-mapping.md", import.meta.url), markdown);

console.log("Wrote docs/gas-merkle-vs-mapping.md");
