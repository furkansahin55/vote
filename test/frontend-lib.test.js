import { expect } from "chai";
import { network } from "hardhat";
import {
  computeCommitment,
  newSecret,
  parseBallotFile,
  restoreBallot,
  saveBallot,
  savePendingBallot,
} from "../frontend/src/lib/commitment.js";
import { explainError } from "../frontend/src/lib/errors.js";

const { ethers } = await network.create();

const CONTRACT = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const VOTER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const OTHER = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const election = { contract: CONTRACT, voter: VOTER };

describe("frontend/lib/commitment", function () {
  it("computes the same commitment as the contract", async function () {
    const voting = await ethers.deployContract("Voting", [["A", "B"], ethers.id("root"), 1]);
    for (const candidate of [0, 1, 255]) {
      for (const voter of [VOTER, OTHER]) {
        const secret = ethers.id(`${candidate}-${voter}`);
        expect(computeCommitment(candidate, secret, voter))
          .to.equal(await voting.computeCommitment(candidate, secret, voter));
      }
    }
  });

  it("creates a different 32-byte secret every time", function () {
    const secrets = Array.from({ length: 100 }, newSecret);
    for (const s of secrets) expect(s).to.match(/^0x[0-9a-f]{64}$/);
    expect(new Set(secrets).size).to.equal(100);
  });

  describe("parseBallotFile", function () {
    const valid = { contract: CONTRACT, voter: VOTER, candidate: 1, secret: ethers.id("s") };
    const parse = (changes) => () => parseBallotFile(JSON.stringify({ ...valid, ...changes }), election);

    it("accepts a valid file, whatever the address case", function () {
      expect(parse({})()).to.deep.equal(valid);
      expect(parse({ voter: VOTER.toLowerCase() })().candidate).to.equal(1);
    });

    it("rejects a file for another election or another voter", function () {
      expect(parse({ contract: OTHER })).to.throw("This secret file belongs to a different election.");
      expect(parse({ voter: OTHER })).to.throw("This secret file belongs to a different voter address.");
    });

    it("rejects a missing or short secret and a candidate that is not a number", function () {
      for (const bad of [{ secret: undefined }, { secret: "0x1234" }, { candidate: "1" }]) {
        expect(parse(bad)).to.throw("This file is not a vote secret file.");
      }
    });

    it("D1: rejects text that is not JSON and JSON that is not an object", function () {
      for (const text of ["", "not json", "null", "[]", "42", '"text"']) {
        expect(() => parseBallotFile(text, election), text).to.throw("This file is not a vote secret file.");
      }
    });

    it("D1: rejects a candidate that is not a non-negative integer", function () {
      for (const candidate of [-1, 1.5, 1e300, null, [1]]) {
        expect(parse({ candidate }), String(candidate)).to.throw("This file is not a vote secret file.");
      }
    });
  });
});

describe("frontend/lib/commitment: stored ballots", function () {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const place = [31337, CONTRACT, VOTER];
  const draft = (candidate) => {
    const secret = newSecret();
    return { candidate, secret, commitment: computeCommitment(candidate, secret, VOTER) };
  };
  let items;

  beforeEach(function () {
    items = new Map();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k) => items.get(k) ?? null,
        setItem: (k, v) => items.set(k, v),
        removeItem: (k) => items.delete(k),
      },
    });
  });
  afterEach(function () {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });

  it("D3: the draft on the chain is saved, whichever attempt it was", function () {
    for (const winner of [0, 1]) {
      items.clear();
      const drafts = [draft(0), draft(1)];
      for (const d of drafts) savePendingBallot(...place, d);
      expect(restoreBallot(...place, ethers.ZeroHash)).to.equal(null);
      expect(restoreBallot(...place, drafts[winner].commitment)).to.deep.equal(drafts[winner]);
      expect(items.size).to.equal(1);
      expect(restoreBallot(...place, drafts[winner].commitment)).to.deep.equal(drafts[winner]);
    }
  });

  it("D3: a rejected attempt does not replace the saved ballot", function () {
    const saved = draft(0);
    saveBallot(...place, saved);
    savePendingBallot(...place, draft(1));
    expect(restoreBallot(...place, saved.commitment)).to.deep.equal(saved);
  });

  it("D2: a saved ballot that does not match the sealed vote counts as missing", function () {
    saveBallot(...place, draft(0));
    expect(restoreBallot(...place, draft(0).commitment)).to.equal(null);
  });
});

describe("frontend/lib/errors", function () {
  let iface;
  before(async function () {
    iface = (await ethers.getContractFactory("Voting")).interface;
  });

  const zeroArgs = (fragment) => fragment.inputs.map(() => 0);

  it("explains every custom error of the contract in plain words", function () {
    const seen = new Set();
    iface.forEachError((fragment) => {
      const data = iface.encodeErrorResult(fragment, zeroArgs(fragment));
      const text = explainError({ message: "execution reverted", data }, iface);
      expect(text, fragment.name).to.not.equal("execution reverted");
      expect(text, fragment.name).to.match(/^[A-Z].*\.$/);
      seen.add(text);
    });
    expect(seen.size).to.equal(12);
  });

  it("finds revert data nested inside a wallet error", function () {
    const data = iface.encodeErrorResult("AlreadyCommitted", []);
    const error = { code: "UNKNOWN_ERROR", info: { error: { data: { originalError: { data } } } } };
    expect(explainError(error, iface)).to.match(/already voted/);
  });

  it("recognises a transaction cancelled in the wallet", function () {
    for (const e of [{ code: "ACTION_REJECTED" }, { code: 4001 }, { info: { error: { code: 4001 } } }]) {
      expect(explainError(e, iface)).to.equal("You cancelled the transaction in your wallet.");
    }
  });

  it("explains nonce errors after a chain restart", function () {
    for (const message of ["Nonce too high. Expected nonce to be 0", "nonce has already been used"]) {
      expect(explainError({ message }, iface)).to.match(/history is out of date/);
    }
  });

  it("explains an unreachable node", function () {
    for (const e of [{ code: "NETWORK_ERROR" }, new TypeError("Failed to fetch"), new Error("connect ECONNREFUSED")]) {
      expect(explainError(e, iface)).to.match(/^Cannot reach the blockchain node/);
    }
  });

  it("D4: explains an address without a contract", async function () {
    const voting = await ethers.getContractAt("Voting", OTHER);
    const error = await voting.phase().then(() => null, (e) => e);
    expect(error?.code).to.equal("BAD_DATA");
    expect(explainError(error, iface)).to.equal("No election found at this address. Run npm run deploy again.");
    expect(explainError({ code: "BAD_DATA", value: "0x01", message: "other" }, iface)).to.equal("other");
  });
});
