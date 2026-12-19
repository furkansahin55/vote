import { short } from "../lib/chain.js";
import { computeCommitment } from "../lib/commitment.js";
import { recomputeRoot, voterList } from "../lib/merkle.js";

/**
 * Observer view: rebuilt only from public contract events. For each revealed
 * vote the page re-computes the hash and checks it against the commitment.
 */
export default function AuditLog({ election }) {
  const { commits, reveals, candidates, results, merkleRoot, voterCount } = election;
  const published = voterList();
  const rootMatches = recomputeRoot() === merkleRoot;
  const countMatches = published.length === voterCount;
  const revealByVoter = new Map(reveals.map((r) => [r.voter.toLowerCase(), r]));

  const rows = commits.map((c) => {
    const r = revealByVoter.get(c.voter.toLowerCase());
    const verified = r ? computeCommitment(r.candidate, r.secret, c.voter) === c.commitment : null;
    return { ...c, reveal: r, verified };
  });

  // Independent recount from events, compared with the contract's tally.
  let recountMatches = null;
  if (results) {
    const recount = candidates.map(() => 0);
    for (const row of rows) if (row.verified) recount[row.reveal.candidate]++;
    recountMatches = recount.every((n, i) => n === results[i]);
  }

  return (
    <section className="card span-2">
      <h2>Public audit trail</h2>
      <p className="muted small">
        Built from on-chain events only. Anyone can repeat this check without a wallet.
      </p>

      <p className="muted small">Voter list</p>
      <p className={rootMatches ? "ok-text" : "err-text"}>
        {rootMatches
          ? "✓ The published voter list rebuilds to the on-chain Merkle root."
          : "✗ The published voter list does not rebuild to the on-chain Merkle root."}
      </p>
      <p className={countMatches ? "ok-text" : "err-text"}>
        {countMatches
          ? "✓ The published voter list length matches the on-chain voter count."
          : "✗ The published voter list length does not match the on-chain voter count."}
      </p>

      {rows.length === 0 ? (
        <p className="muted">No sealed votes yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Voter</th>
                <th>Commitment (on chain)</th>
                <th>Revealed choice</th>
                <th>Hash check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.voter}>
                  <td><code title={row.voter}>{short(row.voter)}</code></td>
                  <td><code className="hash" title={row.commitment}>{row.commitment.slice(0, 18)}…</code></td>
                  <td>{row.reveal ? candidates[row.reveal.candidate] : <span className="muted">hidden</span>}</td>
                  <td>
                    {row.verified === null ? (
                      <span className="muted">—</span>
                    ) : row.verified ? (
                      <span className="ok-text">✓ matches</span>
                    ) : (
                      <span className="err-text">✗ mismatch</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recountMatches !== null && (
        <p className={recountMatches ? "ok-text" : "err-text"}>
          {recountMatches
            ? "✓ Recount from events matches the contract's result."
            : "✗ Recount from events does not match the contract's result."}
        </p>
      )}
    </section>
  );
}
