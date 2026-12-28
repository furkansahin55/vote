import { useState } from "react";
import { deployment } from "../lib/chain.js";
import {
  computeCommitment,
  downloadBallot,
  newSecret,
  opensCommitment,
  parseBallotFile,
  restoreBallot,
  saveBallot,
  savePendingBallot,
} from "../lib/commitment.js";
import { proofFor } from "../lib/merkle.js";

export default function VoterPanel({ election, account, me, ballot, setBallot, busy, send, setNotice }) {
  const [choice, setChoice] = useState(null);
  const { phase, candidates } = election;
  const chosenName = ballot && candidates[ballot.candidate];

  if (!me) return <section className="card"><p className="muted">Loading your ballot…</p></section>;

  async function commit() {
    const secret = newSecret();
    const commitment = computeCommitment(choice, secret, account);
    const draft = {
      contract: deployment.address,
      chainId: deployment.chainId,
      voter: account,
      candidate: choice,
      candidateName: candidates[choice],
      secret,
      commitment,
    };
    // Saved before sending: the tab may be closed before the transaction is mined.
    savePendingBallot(deployment.chainId, deployment.address, account, draft);
    const ok = await send(
      "commit",
      "Your vote is sealed. Only its hash is on the chain. Keep your secret file safe.",
      (c) => c.commitVote(commitment, proofFor(account)),
    );
    if (ok) {
      setBallot(restoreBallot(deployment.chainId, deployment.address, account, commitment) ?? draft);
    }
  }

  function reveal(secret = ballot.secret) {
    return send("reveal", `Your vote for ${candidates[ballot.candidate]} was verified and counted.`, (c) =>
      c.revealVote(ballot.candidate, secret),
    );
  }

  async function onUpload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const b = parseBallotFile(await file.text(), { contract: deployment.address, voter: account });
      if (!opensCommitment(b, me.commitment, account)) {
        throw new Error("This secret does not match your sealed vote.");
      }
      const restored = { ...b, candidateName: candidates[b.candidate], commitment: me.commitment };
      saveBallot(deployment.chainId, deployment.address, account, restored);
      setBallot(restored);
      setNotice({ kind: "ok", text: "Secret file loaded." });
    } catch (err) {
      setNotice({ kind: "error", text: err.message });
    }
  }

  return (
    <section className="card">
      <h2>Your ballot</h2>

      {!me.isVoter && phase === 0 && (
        <p className="warn">
          This address is not on the voter list. You can try to vote, but the contract will reject it.
        </p>
      )}

      {/* ---------------- Commit phase ---------------- */}
      {phase === 0 && !me.committed && (
        <>
          <fieldset className="choices" disabled={!!busy}>
            <legend>Choose a candidate</legend>
            {candidates.map((name, i) => (
              <label key={name} className={choice === i ? "choice selected" : "choice"}>
                <input
                  type="radio"
                  name="candidate"
                  checked={choice === i}
                  onChange={() => setChoice(i)}
                />
                {name}
              </label>
            ))}
          </fieldset>
          <button disabled={choice === null || !!busy} onClick={commit}>
            {busy === "commit" ? "Sealing…" : "Seal my vote"}
          </button>
          <p className="muted small">
            The page creates a random 32-byte secret and sends only
            keccak256(candidate, secret, your address).
          </p>
        </>
      )}

      {phase === 0 && me.committed && (
        <>
          <p className="ok-text">✓ Your vote is sealed.</p>
          <p className="muted small">
            On-chain commitment: <code className="hash">{me.commitment}</code>
          </p>
          {ballot ? (
            <>
              <p>
                Your choice (stored only in this browser): <strong>{chosenName}</strong>
              </p>
              <button className="secondary" onClick={() => downloadBallot(ballot)}>
                Download secret file
              </button>
            </>
          ) : (
            <p className="warn">This browser does not have your secret. Use your downloaded file to reveal.</p>
          )}
          <p className="muted small">Come back when the administrator opens the Reveal phase.</p>
        </>
      )}

      {/* ---------------- Reveal phase ---------------- */}
      {phase === 1 && !me.committed && (
        <p className="muted">You did not seal a vote during the Commit phase, so there is nothing to reveal.</p>
      )}

      {phase === 1 && me.committed && !me.revealed && (
        <>
          {ballot ? (
            <>
              <p>
                Reveal your vote for <strong>{chosenName}</strong>. The contract re-computes the
                hash and counts the vote only if it matches.
              </p>
              <button disabled={!!busy} onClick={() => reveal()}>
                {busy === "reveal" ? "Revealing…" : "Reveal my vote"}
              </button>
            </>
          ) : (
            <>
              <p className="warn">This browser does not have your secret.</p>
              <label className="upload">
                Load secret file
                <input type="file" accept="application/json,.json" onChange={onUpload} />
              </label>
            </>
          )}
        </>
      )}

      {phase >= 1 && me.revealed && (
        <p className="ok-text">
          ✓ Your vote{ballot ? ` for ${chosenName}` : ""} was revealed and counted.
        </p>
      )}

      {phase === 2 && me.committed && !me.revealed && (
        <p className="warn">Your sealed vote was not revealed in time, so it was not counted.</p>
      )}

      {phase === 2 && !me.committed && <p className="muted">The election is finished.</p>}

      <RejectionChecks phase={phase} me={me} ballot={ballot} account={account} busy={busy} send={send} reveal={reveal} />
    </section>
  );
}

/**
 * Demo helpers that deliberately send invalid transactions, so the
 * prototype can show the contract rejecting them (M1 first-version demo).
 */
function RejectionChecks({ phase, me, ballot, account, busy, send, reveal }) {
  const checks = [];
  if (phase === 0 && me.committed) {
    checks.push({
      key: "double",
      label: "Try to vote a second time",
      run: () =>
        send("double", "Unexpected: second vote accepted.", (c) =>
          c.commitVote(computeCommitment(0, newSecret(), account), proofFor(account)),
        ),
    });
  }
  if (phase === 1 && me.committed && !me.revealed && ballot) {
    checks.push({
      key: "wrong",
      label: "Reveal with a wrong secret",
      run: () => reveal(newSecret()),
    });
  }
  if (!checks.length) return null;

  return (
    <details className="checks">
      <summary>Rejection checks (demo)</summary>
      <p className="muted small">These send invalid transactions on purpose. The contract must reject them.</p>
      {checks.map((c) => (
        <button key={c.key} className="secondary" disabled={!!busy} onClick={c.run}>
          {c.label}
        </button>
      ))}
    </details>
  );
}
