import { expect } from "chai";
import { network } from "hardhat";
import { buildVoterTree, proofFor } from "../scripts/lib/voterTree.js";
import { computeCommitment } from "../frontend/src/lib/commitment.js";

const { ethers, networkHelpers } = await network.create();
const { loadFixture, setBalance } = networkHelpers;

const SEEDS = [1, 2, 3, 4, 5];
const SKIP = 0.2; // share of voters who never commit / never reveal
const CHEAT = 0.2; // share of voters who also try something invalid

// mulberry32, seeded so every run repeats the same election.
function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random, min, max) => min + Math.floor(random() * (max - min + 1));

function shuffle(items, random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const sum = (values) => values.reduce((a, b) => a + b, 0n);

describe("Voting: randomised elections", function () {
  this.timeout(120_000);

  for (const seed of SEEDS) {
    it(`seed ${seed}: tally and invariant hold in random order`, async function () {
      const random = seededRandom(seed);
      const candidateCount = between(random, 2, 6);
      const voters = Array.from(
        { length: between(random, 20, 60) },
        (_, i) => new ethers.Wallet(ethers.id(`voter-${seed}-${i}`), ethers.provider),
      );
      for (const v of voters) await setBalance(v.address, ethers.parseEther("1"));

      const tree = buildVoterTree(voters.map((v) => v.address));
      const names = Array.from({ length: candidateCount }, (_, i) => `Candidate ${i}`);
      const voting = await ethers.deployContract("Voting", [names, tree.root, voters.length]);
      const voterCount = await voting.voterCount();

      const ballots = new Map();
      for (const voter of shuffle(voters, random)) {
        if (random() < SKIP) continue;
        const candidate = between(random, 0, candidateCount - 1);
        const secret = ethers.id(`secret-${seed}-${voter.address}`);
        const proof = proofFor(tree, voter.address);
        const commitment = computeCommitment(candidate, secret, voter.address);

        await voting.connect(voter).commitVote(commitment, proof);
        ballots.set(voter, { candidate, secret });

        if (random() < CHEAT) {
          await expect(voting.connect(voter).commitVote(ethers.id("second vote"), proof))
            .to.be.revertedWithCustomError(voting, "AlreadyCommitted");
        }
        const commits = await voting.totalCommits();
        expect(commits).to.equal(BigInt(ballots.size));
        expect(commits <= voterCount).to.equal(true);
        expect(await voting.totalReveals()).to.equal(0n);
      }

      await voting.startReveal();
      const tally = Array(candidateCount).fill(0n);
      for (const [voter, { candidate, secret }] of shuffle(ballots, random)) {
        if (random() < SKIP) continue;
        if (random() < CHEAT) {
          await expect(voting.connect(voter).revealVote((candidate + 1) % candidateCount, secret))
            .to.be.revertedWithCustomError(voting, "CommitmentMismatch");
        }
        await voting.connect(voter).revealVote(candidate, secret);
        tally[candidate]++;

        const results = [...(await voting.getResults())];
        const reveals = await voting.totalReveals();
        expect(results).to.deep.equal(tally);
        expect(sum(results)).to.equal(reveals);
        expect(reveals <= (await voting.totalCommits())).to.equal(true);
      }

      await voting.finish();
      expect([...(await voting.getResults())]).to.deep.equal(tally);
      console.log(
        `        seed ${seed}: voters=${voters.length} candidates=${candidateCount} ` +
          `commits=${ballots.size} reveals=${sum(tally)} result=[${tally.join(", ")}]`,
      );
    });
  }
});

describe("Voting: extra edge cases", function () {
  async function deployFixture() {
    const [admin, v1, v2, outsider] = await ethers.getSigners();
    const tree = buildVoterTree([v1.address, v2.address]);
    const voting = await ethers.deployContract("Voting", [["Alice", "Bob"], tree.root, 2]);
    return { voting, tree, admin, v1, v2, outsider };
  }

  it("a copied commitment is stored but can never be revealed", async function () {
    const { voting, tree, v1, v2 } = await loadFixture(deployFixture);
    const secret = ethers.id("v1 secret");
    const commitment = computeCommitment(0, secret, v1.address);
    await voting.connect(v1).commitVote(commitment, proofFor(tree, v1.address));
    await voting.connect(v2).commitVote(commitment, proofFor(tree, v2.address));
    await voting.startReveal();

    await voting.connect(v1).revealVote(0, secret);
    await expect(voting.connect(v2).revealVote(0, secret))
      .to.be.revertedWithCustomError(voting, "CommitmentMismatch");
    expect([...(await voting.getResults())]).to.deep.equal([1n, 0n]);
  });

  it("a commit that runs out of gas stores nothing and can be repeated", async function () {
    const { voting, tree, v1 } = await loadFixture(deployFixture);
    const commitment = computeCommitment(1, ethers.id("s"), v1.address);
    const proof = proofFor(tree, v1.address);

    let error;
    try {
      await (await voting.connect(v1).commitVote(commitment, proof, { gasLimit: 40_000 })).wait();
    } catch (e) {
      error = e;
    }
    expect(error?.message).to.match(/out of gas/i);
    expect(await voting.totalCommits()).to.equal(0n);
    expect((await voting.ballots(v1.address)).commitment).to.equal(ethers.ZeroHash);

    await voting.connect(v1).commitVote(commitment, proof);
    expect(await voting.totalCommits()).to.equal(1n);
  });

  it("an election with a single voter works with an empty proof", async function () {
    const [, v1] = await ethers.getSigners();
    const tree = buildVoterTree([v1.address]);
    const proof = proofFor(tree, v1.address);
    expect(proof).to.deep.equal([]);

    const voting = await ethers.deployContract("Voting", [["Alice", "Bob"], tree.root, 1]);
    const secret = ethers.id("only voter");
    await voting.connect(v1).commitVote(computeCommitment(1, secret, v1.address), proof);
    await voting.startReveal();
    await voting.connect(v1).revealVote(1, secret);
    await voting.finish();
    expect([...(await voting.getResults())]).to.deep.equal([0n, 1n]);
  });

  it("an election without any commit finishes with zero votes", async function () {
    const { voting } = await loadFixture(deployFixture);
    await voting.startReveal();
    await voting.finish();
    expect([...(await voting.getResults())]).to.deep.equal([0n, 0n]);
    expect(await voting.totalCommits()).to.equal(0n);
  });

  it("the admin cannot vote when not on the voter list", async function () {
    const { voting, tree, admin, v1 } = await loadFixture(deployFixture);
    const commitment = computeCommitment(0, ethers.id("a"), admin.address);
    for (const proof of [[], proofFor(tree, v1.address)]) {
      await expect(voting.connect(admin).commitVote(commitment, proof))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    }
  });

  it("anyone can read the results during Reveal and Finished", async function () {
    const { voting, outsider } = await loadFixture(deployFixture);
    const asOutsider = voting.connect(outsider);
    await expect(asOutsider.getResults()).to.be.revertedWithCustomError(voting, "ResultsHidden");
    await voting.startReveal();
    expect([...(await asOutsider.getResults())]).to.deep.equal([0n, 0n]);
    await voting.finish();
    expect([...(await asOutsider.getResults())]).to.deep.equal([0n, 0n]);
  });
});
