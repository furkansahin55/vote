// Turns contract reverts and wallet errors into plain words (M2 §2).

const MESSAGES = {
  NotAdmin: "Only the election administrator can do this.",
  WrongPhase: "This action is not allowed in the current phase.",
  NotRegistered: "Rejected: this address is not on the voter list.",
  AlreadyCommitted: "Rejected: this address has already voted. A vote cannot be changed.",
  EmptyCommitment: "Rejected: the commitment is empty.",
  NoCommitment: "Rejected: this address has no sealed vote to reveal.",
  AlreadyRevealed: "Rejected: this vote was already revealed and counted.",
  InvalidCandidate: "Rejected: that candidate does not exist.",
  CommitmentMismatch: "Rejected: the candidate and secret do not match the sealed vote.",
  ResultsHidden: "Results are hidden until the Commit phase ends.",
  NeedTwoCandidates: "An election needs at least two candidates.",
  EmptyVoterList: "The voter list is empty.",
};

/** Find revert data anywhere inside a (possibly wallet-wrapped) error. */
function findRevertData(err, depth = 0) {
  if (!err || depth > 6) return null;
  if (typeof err === "string") return /^0x[0-9a-fA-F]{8}/.test(err) ? err : null;
  if (typeof err !== "object") return null;
  for (const key of ["data", "error", "info", "cause", "originalError"]) {
    const found = findRevertData(err[key], depth + 1);
    if (found) return found;
  }
  return null;
}

export function explainError(err, iface) {
  if (err?.code === "ACTION_REJECTED" || err?.code === 4001 || err?.info?.error?.code === 4001) {
    return "You cancelled the transaction in your wallet.";
  }

  let name = err?.revert?.name;
  if (!name && iface) {
    const data = findRevertData(err);
    if (data) {
      try {
        name = iface.parseError(data)?.name;
      } catch {
        /* not one of our errors */
      }
    }
  }
  if (name && MESSAGES[name]) return MESSAGES[name];

  const walletText = [err?.message, err?.shortMessage, err?.info?.error?.message, err?.error?.message]
    .filter(Boolean)
    .join(" ");
  if (/nonce too high|nonce has already been used/i.test(walletText)) {
    return "Your wallet's transaction history is out of date because the local chain was restarted. In MetaMask: Settings → Advanced → Clear activity tab data.";
  }

  if (err?.code === "NETWORK_ERROR" || /failed to fetch|ECONNREFUSED/i.test(err?.message ?? "")) {
    return "Cannot reach the blockchain node. Is `npx hardhat node` running?";
  }
  // Nodes answer 0x when the address has no contract.
  if (err?.code === "BAD_DATA" && err?.value === "0x") {
    return "No election found at this address. Run npm run deploy again.";
  }
  return err?.shortMessage ?? err?.message ?? String(err);
}
