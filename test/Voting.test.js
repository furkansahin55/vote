import { expect } from "chai";
import { network } from "hardhat";
import { buildVoterTree, proofFor } from "../scripts/lib/voterTree.js";

const { ethers, networkHelpers } = await network.create();
const { loadFixture } = networkHelpers;

const CANDIDATES = ["Alice", "Bob", "Carol"];
const Phase = { Commit: 0n, Reveal: 1n, Finished: 2n };

/** Same hash the frontend computes (see frontend/src/commitment.js). */
function commitmentFor(candidate, secret, voter) {
  return ethers.solidityPackedKeccak256(
    ["uint256", "bytes32", "address"],
    [candidate, secret, voter],
  );
}

const randomSecret = () => ethers.hexlify(ethers.randomBytes(32));

async function deployFixture() {
  const [admin, v1, v2, v3, outsider] = await ethers.getSigners();
  const voters = [v1, v2, v3];
  const tree = buildVoterTree(voters.map((v) => v.address));
  const voting = await ethers.deployContract("Voting", [CANDIDATES, tree.root, 3]);
  return { voting, admin, voters, outsider, tree };
}

async function commit(voting, tree, signer, commitment) {
  return voting.connect(signer).commitVote(commitment, proofFor(tree, signer.address));
}

/** Each voter commits; returns the (candidate, secret) each one used. */
async function commitAll(voting, tree, voters, choices) {
  const ballots = [];
  for (let i = 0; i < voters.length; i++) {
    const secret = randomSecret();
    const candidate = choices[i];
    await commit(voting, tree, voters[i], commitmentFor(candidate, secret, voters[i].address));
    ballots.push({ candidate, secret });
  }
  return ballots;
}

/** M2 §4 invariant: sum(votes) == reveals <= commits <= registered voters. */
async function expectInvariant(voting) {
  const reveals = await voting.totalReveals();
  const commits = await voting.totalCommits();
  const voters = await voting.voterCount();
  expect(reveals <= commits).to.equal(true);
  expect(commits <= voters).to.equal(true);
  if ((await voting.phase()) !== Phase.Commit) {
    const results = await voting.getResults();
    expect(results.reduce((a, b) => a + b, 0n)).to.equal(reveals);
  }
}

describe("Voting", function () {
  describe("deployment", function () {
    it("stores candidates, whitelist and starts in Commit", async function () {
      const { voting, admin, voters, outsider, tree } = await loadFixture(deployFixture);
      expect(await voting.getCandidates()).to.deep.equal(CANDIDATES);
      expect(await voting.admin()).to.equal(admin.address);
      expect(await voting.phase()).to.equal(Phase.Commit);
      expect(await voting.merkleRoot()).to.equal(tree.root);
      expect(await voting.voterCount()).to.equal(3n);
      for (const v of voters) {
        expect(await voting.isVoter(v.address, proofFor(tree, v.address))).to.equal(true);
      }
      expect(await voting.isVoter(outsider.address, [])).to.equal(false);
    });

    it("rejects fewer than two candidates", async function () {
      const [, v1] = await ethers.getSigners();
      const tree = buildVoterTree([v1.address]);
      const factory = await ethers.getContractFactory("Voting");
      await expect(ethers.deployContract("Voting", [["Solo"], tree.root, 1]))
        .to.be.revertedWithCustomError(factory, "NeedTwoCandidates");
    });

    it("buildVoterTree rejects duplicates, the zero address and an empty list", async function () {
      const [, v1] = await ethers.getSigners();
      expect(() => buildVoterTree([v1.address, v1.address])).to.throw(/Duplicate voter address/);
      expect(() =>
        buildVoterTree([v1.address, v1.address.toLowerCase()]),
      ).to.throw(/Duplicate voter address/);
      expect(() => buildVoterTree([ethers.ZeroAddress])).to.throw(/Invalid voter address/);
      expect(() => buildVoterTree([])).to.throw("Voter list is empty");
    });

    it("rejects an empty voter list in the constructor", async function () {
      const [, v1] = await ethers.getSigners();
      const tree = buildVoterTree([v1.address]);
      const factory = await ethers.getContractFactory("Voting");
      await expect(ethers.deployContract("Voting", [CANDIDATES, ethers.ZeroHash, 1]))
        .to.be.revertedWithCustomError(factory, "EmptyVoterList");
      await expect(ethers.deployContract("Voting", [CANDIDATES, tree.root, 0]))
        .to.be.revertedWithCustomError(factory, "EmptyVoterList");
    });
  });

  describe("full election (M1 demo scenario)", function () {
    it("3 voters commit, nothing visible, all reveal, results correct", async function () {
      const { voting, admin, voters, tree } = await loadFixture(deployFixture);

      const ballots = await commitAll(voting, tree, voters, [0, 1, 0]);
      await expectInvariant(voting);

      // During Commit: only hashes on chain, results hidden.
      await expect(voting.getResults()).to.be.revertedWithCustomError(voting, "ResultsHidden");
      for (const v of voters) {
        const b = await voting.ballots(v.address);
        expect(b.commitment).to.not.equal(ethers.ZeroHash);
        expect(b.revealed).to.equal(false);
      }

      await expect(voting.connect(admin).startReveal())
        .to.emit(voting, "PhaseChanged")
        .withArgs(Phase.Reveal);

      for (let i = 0; i < voters.length; i++) {
        await expect(voting.connect(voters[i]).revealVote(ballots[i].candidate, ballots[i].secret))
          .to.emit(voting, "VoteRevealed")
          .withArgs(voters[i].address, ballots[i].candidate, ballots[i].secret);
        await expectInvariant(voting);
      }

      await voting.connect(admin).finish();
      expect(await voting.phase()).to.equal(Phase.Finished);
      expect(await voting.getResults()).to.deep.equal([2n, 1n, 0n]);
      expect(await voting.totalCommits()).to.equal(3n);
      expect(await voting.totalReveals()).to.equal(3n);
    });

    it("counts only revealed votes and reports the unrevealed ones", async function () {
      const { voting, admin, voters, tree } = await loadFixture(deployFixture);
      const ballots = await commitAll(voting, tree, voters, [2, 2, 1]);
      await voting.connect(admin).startReveal();
      await voting.connect(voters[0]).revealVote(ballots[0].candidate, ballots[0].secret);
      await voting.connect(admin).finish();

      expect(await voting.getResults()).to.deep.equal([0n, 0n, 1n]);
      expect((await voting.totalCommits()) - (await voting.totalReveals())).to.equal(2n);
      await expectInvariant(voting);
    });
  });

  describe("commit rules", function () {
    it("rejects an unregistered address", async function () {
      const { voting, outsider, tree } = await loadFixture(deployFixture);
      const c = commitmentFor(0, randomSecret(), outsider.address);
      await expect(voting.connect(outsider).commitVote(c, proofFor(tree, outsider.address)))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("rejects a second commit (double vote)", async function () {
      const { voting, voters, tree } = await loadFixture(deployFixture);
      const [v1] = voters;
      await commit(voting, tree, v1, commitmentFor(0, randomSecret(), v1.address));
      await expect(commit(voting, tree, v1, commitmentFor(1, randomSecret(), v1.address)))
        .to.be.revertedWithCustomError(voting, "AlreadyCommitted");
      expect(await voting.totalCommits()).to.equal(1n);
    });

    it("rejects an empty commitment", async function () {
      const { voting, voters, tree } = await loadFixture(deployFixture);
      await expect(commit(voting, tree, voters[0], ethers.ZeroHash))
        .to.be.revertedWithCustomError(voting, "EmptyCommitment");
    });

    it("rejects commits after the Commit phase", async function () {
      const { voting, admin, voters, tree } = await loadFixture(deployFixture);
      await voting.connect(admin).startReveal();
      const v = voters[0];
      await expect(commit(voting, tree, v, commitmentFor(0, randomSecret(), v.address)))
        .to.be.revertedWithCustomError(voting, "WrongPhase")
        .withArgs(Phase.Commit, Phase.Reveal);
    });

    it("emits VoteCommitted with only the hash", async function () {
      const { voting, voters, tree } = await loadFixture(deployFixture);
      const v = voters[0];
      const c = commitmentFor(1, randomSecret(), v.address);
      await expect(commit(voting, tree, v, c))
        .to.emit(voting, "VoteCommitted")
        .withArgs(v.address, c);
    });
  });

  describe("reveal rules", function () {
    async function committedFixture() {
      const base = await deployFixture();
      const ballots = await commitAll(base.voting, base.tree, base.voters, [0, 1, 2]);
      return { ...base, ballots };
    }

    it("rejects reveal during the Commit phase", async function () {
      const { voting, voters, ballots } = await loadFixture(committedFixture);
      await expect(voting.connect(voters[0]).revealVote(ballots[0].candidate, ballots[0].secret))
        .to.be.revertedWithCustomError(voting, "WrongPhase")
        .withArgs(Phase.Reveal, Phase.Commit);
    });

    it("rejects a wrong secret", async function () {
      const { voting, admin, voters, ballots } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      await expect(voting.connect(voters[0]).revealVote(ballots[0].candidate, randomSecret()))
        .to.be.revertedWithCustomError(voting, "CommitmentMismatch");
    });

    it("rejects revealing a different candidate than committed", async function () {
      const { voting, admin, voters, ballots } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      await expect(voting.connect(voters[0]).revealVote(1, ballots[0].secret))
        .to.be.revertedWithCustomError(voting, "CommitmentMismatch");
    });

    it("rejects copying another voter's reveal (address is in the hash)", async function () {
      const { voting, admin, voters, ballots } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      // voters[1] tries to submit voters[0]'s candidate + secret
      await expect(voting.connect(voters[1]).revealVote(ballots[0].candidate, ballots[0].secret))
        .to.be.revertedWithCustomError(voting, "CommitmentMismatch");
    });

    it("rejects a second reveal", async function () {
      const { voting, admin, voters, ballots } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      await voting.connect(voters[0]).revealVote(ballots[0].candidate, ballots[0].secret);
      await expect(voting.connect(voters[0]).revealVote(ballots[0].candidate, ballots[0].secret))
        .to.be.revertedWithCustomError(voting, "AlreadyRevealed");
      expect(await voting.getResults()).to.deep.equal([1n, 0n, 0n]);
    });

    it("rejects reveal from someone who never committed", async function () {
      const { voting, admin, outsider } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      await expect(voting.connect(outsider).revealVote(0, randomSecret()))
        .to.be.revertedWithCustomError(voting, "NoCommitment");
    });

    it("rejects an out-of-range candidate index", async function () {
      const { voting, admin, voters, tree } = await loadFixture(deployFixture);
      const v = voters[0];
      const secret = randomSecret();
      await commit(voting, tree, v, commitmentFor(7, secret, v.address));
      await voting.connect(admin).startReveal();
      await expect(voting.connect(v).revealVote(7, secret))
        .to.be.revertedWithCustomError(voting, "InvalidCandidate");
    });

    it("rejects reveals after the election is finished", async function () {
      const { voting, admin, voters, ballots } = await loadFixture(committedFixture);
      await voting.connect(admin).startReveal();
      await voting.connect(admin).finish();
      await expect(voting.connect(voters[0]).revealVote(ballots[0].candidate, ballots[0].secret))
        .to.be.revertedWithCustomError(voting, "WrongPhase")
        .withArgs(Phase.Reveal, Phase.Finished);
    });
  });

  describe("phase control", function () {
    it("only the admin can change phases", async function () {
      const { voting, voters } = await loadFixture(deployFixture);
      await expect(voting.connect(voters[0]).startReveal())
        .to.be.revertedWithCustomError(voting, "NotAdmin");
    });

    it("phases only move forward", async function () {
      const { voting, admin } = await loadFixture(deployFixture);
      await expect(voting.connect(admin).finish())
        .to.be.revertedWithCustomError(voting, "WrongPhase")
        .withArgs(Phase.Reveal, Phase.Commit);
      await voting.connect(admin).startReveal();
      await expect(voting.connect(admin).startReveal())
        .to.be.revertedWithCustomError(voting, "WrongPhase");
      await voting.connect(admin).finish();
      await expect(voting.connect(admin).finish())
        .to.be.revertedWithCustomError(voting, "WrongPhase");
    });
  });

  describe("hash compatibility", function () {
    it("contract hash equals the off-chain (frontend) hash", async function () {
      const { voting, voters } = await loadFixture(deployFixture);
      for (let candidate = 0; candidate < CANDIDATES.length; candidate++) {
        const secret = randomSecret();
        const voter = voters[candidate].address;
        expect(await voting.computeCommitment(candidate, secret, voter))
          .to.equal(commitmentFor(candidate, secret, voter));
      }
    });
  });

  describe("merkle whitelist", function () {
    it("rejects an outsider with an empty proof", async function () {
      const { voting, outsider } = await loadFixture(deployFixture);
      const c = commitmentFor(0, randomSecret(), outsider.address);
      await expect(voting.connect(outsider).commitVote(c, []))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("rejects an outsider using voter 1's valid proof", async function () {
      const { voting, voters, outsider, tree } = await loadFixture(deployFixture);
      const c = commitmentFor(0, randomSecret(), outsider.address);
      await expect(voting.connect(outsider).commitVote(c, proofFor(tree, voters[0].address)))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("rejects voter 1 with a tampered proof", async function () {
      const { voting, voters, tree } = await loadFixture(deployFixture);
      const v1 = voters[0];
      const proof = proofFor(tree, v1.address).map((h) => h);
      const bytes = ethers.getBytes(proof[0]);
      bytes[0] ^= 0xff;
      proof[0] = ethers.hexlify(bytes);
      const c = commitmentFor(0, randomSecret(), v1.address);
      await expect(voting.connect(v1).commitVote(c, proof))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("rejects voter 1 with voter 2's proof", async function () {
      const { voting, voters, tree } = await loadFixture(deployFixture);
      const [v1, v2] = voters;
      const c = commitmentFor(0, randomSecret(), v1.address);
      await expect(voting.connect(v1).commitVote(c, proofFor(tree, v2.address)))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("rejects voter 1 with a proof from a different election's tree", async function () {
      const { voting, voters } = await loadFixture(deployFixture);
      const v1 = voters[0];
      const otherAddresses = [
        v1.address,
        ethers.Wallet.createRandom().address,
        ethers.Wallet.createRandom().address,
        ethers.Wallet.createRandom().address,
      ];
      const otherTree = buildVoterTree(otherAddresses);
      await ethers.deployContract("Voting", [CANDIDATES, otherTree.root, otherAddresses.length]);
      const c = commitmentFor(0, randomSecret(), v1.address);
      await expect(voting.connect(v1).commitVote(c, proofFor(otherTree, v1.address)))
        .to.be.revertedWithCustomError(voting, "NotRegistered");
    });

    it("lets voter 1 commit on a 256-entry tree", async function () {
      const { voters } = await loadFixture(deployFixture);
      const v1 = voters[0];
      const addresses = Array.from({ length: 255 }, () => ethers.Wallet.createRandom().address);
      addresses.splice(128, 0, v1.address);
      const largeTree = buildVoterTree(addresses);
      const voting = await ethers.deployContract("Voting", [CANDIDATES, largeTree.root, 256]);
      await commit(voting, largeTree, v1, commitmentFor(0, randomSecret(), v1.address));
      expect(await voting.totalCommits()).to.equal(1n);
    });

    it("JS tree proofs match the contract for every fixture leaf", async function () {
      const { voting, tree } = await loadFixture(deployFixture);
      expect(await voting.merkleRoot()).to.equal(tree.root);
      for (const [, value] of tree.entries()) {
        const addr = value[0];
        expect(await voting.isVoter(addr, proofFor(tree, addr))).to.equal(true);
      }
    });
  });
});
