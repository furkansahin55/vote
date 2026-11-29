export default function Results({ election }) {
  const { phase, candidates, results, totalCommits, totalReveals } = election;

  if (!results) {
    return (
      <section className="card">
        <h2>Results</h2>
        <p className="sealed">🔒 Hidden while voting is open</p>
        <p className="muted small">
          The chain holds only hashes right now. Nobody, including the administrator, can see a
          choice before the Reveal phase.
        </p>
      </section>
    );
  }

  const max = Math.max(...results, 0);
  const unrevealed = totalCommits - totalReveals;

  return (
    <section className="card">
      <h2>
        Results <span className="badge">{phase === 2 ? "Final" : "Counting"}</span>
      </h2>
      <ul className="bars">
        {candidates.map((name, i) => {
          const pct = totalReveals ? (results[i] / totalReveals) * 100 : 0;
          const leading = phase === 2 && max > 0 && results[i] === max;
          return (
            <li key={name} className={leading ? "leading" : ""}>
              <div className="bar-label">
                <span>{name}{leading ? " ★" : ""}</span>
                <span>
                  {results[i]} vote{results[i] === 1 ? "" : "s"}
                </span>
              </div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${pct}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="muted small">
        {totalReveals} counted · {unrevealed} sealed vote{unrevealed === 1 ? "" : "s"} not revealed
        {phase === 2 && unrevealed > 0 ? " (not counted)" : ""}
      </p>
    </section>
  );
}
