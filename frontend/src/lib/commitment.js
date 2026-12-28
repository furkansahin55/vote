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

const pendingKey = (chainId, contract, voter) => `${storageKey(chainId, contract, voter)}:pending`;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function saveBallot(chainId, contract, voter, ballot) {
  return writeJson(storageKey(chainId, contract, voter), ballot);
}

// A list, so a second attempt cannot overwrite the secret of the first.
export function savePendingBallot(chainId, contract, voter, draft) {
  const key = pendingKey(chainId, contract, voter);
  const list = readJson(key);
  writeJson(key, [...(Array.isArray(list) ? list : []), draft]);
}

export function opensCommitment(ballot, commitment, voter) {
  try {
    return computeCommitment(ballot.candidate, ballot.secret, voter) === commitment;
  } catch {
    return false;
  }
}

// Stored data can be stale or wrong, so only a match with the chain counts.
export function restoreBallot(chainId, contract, voter, commitment) {
  const saved = readJson(storageKey(chainId, contract, voter));
  if (opensCommitment(saved, commitment, voter)) return saved;

  const key = pendingKey(chainId, contract, voter);
  const list = readJson(key);
  const draft = Array.isArray(list) ? list.find((d) => opensCommitment(d, commitment, voter)) : null;
  if (!draft) return null;
  if (saveBallot(chainId, contract, voter, draft)) localStorage.removeItem(key);
  return draft;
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
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    b = null;
  }
  const valid =
    Number.isSafeInteger(b?.candidate) &&
    b.candidate >= 0 &&
    typeof b.secret === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(b.secret);
  if (!valid) throw new Error("This file is not a vote secret file.");

  if (String(b.contract).toLowerCase() !== contract.toLowerCase()) {
    throw new Error("This secret file belongs to a different election.");
  }
  if (String(b.voter).toLowerCase() !== voter.toLowerCase()) {
    throw new Error("This secret file belongs to a different voter address.");
  }
  return b;
}
