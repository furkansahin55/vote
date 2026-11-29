export default function AdminPanel({ election, busy, send }) {
  const { phase, totalCommits, voterCount, totalReveals } = election;

  return (
    <section className="card">
      <h2>Administrator</h2>

      {phase === 0 && (
        <>
          <p>
            {totalCommits} of {voterCount} voters have sealed a vote. Closing the Commit phase stops
            new votes and lets voters reveal.
          </p>
          <button
            disabled={!!busy}
            onClick={() =>
              send("startReveal", "Commit phase closed. Voters can now reveal.", (c) =>
                c.startReveal(),
              )
            }
          >
            {busy === "startReveal" ? "Closing…" : "Close voting & start reveal"}
          </button>
        </>
      )}

      {phase === 1 && (
        <>
          <p>
            {totalReveals} of {totalCommits} sealed votes revealed. Finishing makes the result final;
            unrevealed votes will not be counted.
          </p>
          <button
            disabled={!!busy}
            onClick={() =>
              send("finish", "Election finished. Results are final.", (c) => c.finish())
            }
          >
            {busy === "finish" ? "Finishing…" : "Finish election"}
          </button>
        </>
      )}

      {phase === 2 && <p>The election is finished. No more transactions are accepted.</p>}

      <p className="muted small">Phases only move forward. The contract rejects any other order.</p>
    </section>
  );
}
