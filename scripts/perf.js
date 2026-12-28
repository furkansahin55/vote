import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { network } from "hardhat";
import { computeCommitment } from "../frontend/src/lib/commitment.js";
import { buildVoterTree, proofFor } from "./lib/voterTree.js";

const RUNS = 5;
const TREE_SIZES = [100, 1000, 5000, 10000];
const AUDIT_SIZES = [50, 200, 500];
const CANDIDATE_COUNTS = [2, 10, 50];

const { ethers, networkHelpers } = await network.create();

async function measure(fn) {
  const times = [];
  let value;
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    value = await fn();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { ms: times[Math.floor(RUNS / 2)], value };
}

const ms = (value) => value.toFixed(2);
const names = (count) => Array.from({ length: count }, (_, i) => `Candidate ${i}`);

function table(rows) {
  const columns = Object.keys(rows[0]);
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [line(columns), line(columns.map(() => "---")), ...rows.map((r) => line(Object.values(r)))].join("\n");
}

async function measureTree(n) {
  const voters = Array.from({ length: n }, (_, i) => ethers.getAddress(ethers.dataSlice(ethers.id(`voter-${i}`), 12)));
  const build = await measure(() => buildVoterTree(voters));
  const tree = build.value;
  const proof = await measure(() => proofFor(tree, voters[n - 1]));
  return {
    voters: n,
    "build tree (ms)": ms(build.ms),
    "find proof, last voter (ms)": ms(proof.ms),
    "proof length": proof.value.length,
    "tree JSON (KB)": (Buffer.byteLength(JSON.stringify(tree.dump())) / 1024).toFixed(1),
  };
}

async function measureAudit(n) {
  const voters = Array.from({ length: n }, (_, i) => new ethers.Wallet(ethers.id(`audit-${n}-${i}`), ethers.provider));
  for (const v of voters) await networkHelpers.setBalance(v.address, ethers.parseEther("1"));
  const tree = buildVoterTree(voters.map((v) => v.address));
  const voting = await ethers.deployContract("Voting", [names(3), tree.root, n]);

  const ballots = voters.map((voter, i) => ({ voter, candidate: i % 3, secret: ethers.id(`secret-${i}`) }));
  for (const { voter, candidate, secret } of ballots) {
    await voting.connect(voter).commitVote(computeCommitment(candidate, secret, voter.address), proofFor(tree, voter.address));
  }
  await voting.startReveal();
  for (const { voter, candidate, secret } of ballots) await voting.connect(voter).revealVote(candidate, secret);

  const read = await measure(() =>
    Promise.all([voting.queryFilter("VoteCommitted", 0), voting.queryFilter("VoteRevealed", 0)]),
  );
  const [commits, reveals] = read.value;
  const check = await measure(() => {
    const byVoter = new Map(commits.map((e) => [e.args.voter, e.args.commitment]));
    return reveals.filter(
      ({ args }) => computeCommitment(args.candidate, args.secret, args.voter) === byVoter.get(args.voter),
    );
  });
  const recount = await measure(() => {
    const tally = [0n, 0n, 0n];
    for (const { args } of check.value) tally[Number(args.candidate)]++;
    return tally;
  });

  const expected = [...(await voting.getResults())];
  if (check.value.length !== n || recount.value.join() !== expected.join()) {
    throw new Error(`Audit of ${n} votes does not match the contract: ${recount.value} instead of ${expected}`);
  }
  return {
    votes: n,
    "read events (ms)": ms(read.ms),
    "recompute commitments (ms)": ms(check.ms),
    "recount (ms)": ms(recount.ms),
    "total (ms)": ms(read.ms + check.ms + recount.ms),
  };
}

async function measureGas(count) {
  const [, ...signers] = await ethers.getSigners();
  const voters = signers.slice(0, 3);
  const [voter] = voters;
  const tree = buildVoterTree(voters.map((v) => v.address));
  const voting = await ethers.deployContract("Voting", [names(count), tree.root, voters.length]);
  const gasUsed = async (tx) => (await (await tx).wait()).gasUsed;

  const candidate = count - 1;
  const secret = ethers.id("gas");
  const deploy = await gasUsed(voting.deploymentTransaction());
  const commit = await gasUsed(
    voting.connect(voter).commitVote(computeCommitment(candidate, secret, voter.address), proofFor(tree, voter.address)),
  );
  await voting.startReveal();
  const reveal = await gasUsed(voting.connect(voter).revealVote(candidate, secret));
  const getResults = await voting.getResults.estimateGas();
  return { candidates: count, deploy, commit, reveal, "getResults (estimateGas)": getResults };
}

async function rowsFor(sizes, fn) {
  const rows = [];
  for (const size of sizes) rows.push(await fn(size));
  console.table(rows);
  return table(rows);
}

const trees = await rowsFor(TREE_SIZES, measureTree);
const audits = await rowsFor(AUDIT_SIZES, measureAudit);
const gas = await rowsFor(CANDIDATE_COUNTS, measureGas);

const markdown = `# Performance

Measured with \`npm run perf\`. Times depend on the machine, gas does not.

- Date: ${new Date().toISOString().slice(0, 10)}
- Node: ${process.version}
- CPU: ${os.cpus()[0].model.trim()} (${os.cpus().length} logical cores)
- OS: ${os.version()} (${os.release()}, ${os.arch()})

## Voter tree (off-chain)

Median of ${RUNS} runs. The proof search is linear, so the last voter in the list is the slowest case.
The tree JSON is the \`tree.dump()\` that the page downloads.

${trees}

## Audit by an observer

Every vote is committed and revealed. The audit reads the events, recomputes each commitment and counts
again; the script stops if the recount differs from the contract. Median of ${RUNS} runs on Hardhat's
in-process network, so reading events includes no network delay.

${audits}

## Gas by number of candidates

Three registered voters; one commit and one reveal for the last candidate. \`getResults\` is a free read
for a page; its gas only matters if another contract calls it.

${gas}
`;

const outDir = new URL("../docs/m5/", import.meta.url);
await mkdir(outDir, { recursive: true });
await writeFile(new URL("performance.md", outDir), markdown);
console.log("Wrote docs/m5/performance.md");
