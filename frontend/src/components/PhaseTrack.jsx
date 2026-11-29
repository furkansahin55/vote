import { PHASES } from "../lib/chain.js";

const HINTS = [
  "Voters submit sealed votes. Choices are hidden.",
  "Voters open their sealed votes. Each is checked and counted.",
  "Voting is closed. Results are final.",
];

export default function PhaseTrack({ phase }) {
  return (
    <div>
      <ol className="phases" aria-label="Election phase">
        {PHASES.map((name, i) => (
          <li
            key={name}
            className={i < phase ? "done" : i === phase ? "current" : ""}
            aria-current={i === phase ? "step" : undefined}
          >
            <span className="dot">{i < phase ? "✓" : i + 1}</span>
            {name}
          </li>
        ))}
      </ol>
      <p className="phase-hint">{HINTS[phase]}</p>
    </div>
  );
}
