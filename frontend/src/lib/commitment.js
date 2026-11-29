import { hexlify, randomBytes, solidityPackedKeccak256 } from "ethers";

/**
 * h = keccak256(abi.encodePacked(uint256 candidate, bytes32 secret, address voter))
 * Must match Voting.computeCommitment (checked by the "hash compatibility" test).
 */
export function computeCommitment(candidate, secret, voter) {
  return solidityPackedKeccak256(["uint256", "bytes32", "address"], [candidate, secret, voter]);
}

/** 32 random bytes from the browser's CSPRNG. */
export function newSecret() {
  return hexlify(randomBytes(32));
}

// ---------------------------------------------------------------------------
// Secret storage: kept in this browser and offered as a downloadable file.
// ---------------------------------------------------------------------------

const storageKey = (chainId, contract, voter) =>
  `sealed-vote:${chainId}:${contract.toLowerCase()}:${voter.toLowerCase()}`;

export function saveBallot(chainId, contract, voter, ballot) {
  try {
    localStorage.setItem(storageKey(chainId, contract, voter), JSON.stringify(ballot));
  } catch {
    /* storage unavailable: the download is the fallback */
  }
}

export function loadBallot(chainId, contract, voter) {
  try {
    const raw = localStorage.getItem(storageKey(chainId, contract, voter));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function downloadBallot(ballot) {
  const blob = new Blob([JSON.stringify(ballot, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `vote-secret-${ballot.voter.slice(0, 8)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Parse an uploaded secret file and check it belongs to this voter/election. */
export function parseBallotFile(text, { contract, voter }) {
  const b = JSON.parse(text);
  if (typeof b.candidate !== "number" || !/^0x[0-9a-fA-F]{64}$/.test(b.secret ?? "")) {
    throw new Error("This file is not a vote secret file.");
  }
  if (b.contract?.toLowerCase() !== contract.toLowerCase()) {
    throw new Error("This secret file belongs to a different election.");
  }
  if (b.voter?.toLowerCase() !== voter.toLowerCase()) {
    throw new Error("This secret file belongs to a different voter address.");
  }
  return b;
}
