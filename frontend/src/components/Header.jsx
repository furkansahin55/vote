import { IS_LOCAL_CHAIN, short } from "../lib/chain.js";

function RoleBadge({ isAdmin, me }) {
  if (isAdmin) return <span className="badge admin">Administrator</span>;
  if (!me) return null;
  return me.isVoter ? (
    <span className="badge voter">Registered voter</span>
  ) : (
    <span className="badge outsider">Not registered</span>
  );
}

export default function Header({
  account,
  mode,
  locals,
  localLabel,
  isAdmin,
  me,
  onConnectWallet,
  onSelectLocal,
  onDisconnect,
}) {
  return (
    <header className="header">
      <div>
        <h1>Sealed Vote</h1>
        <p className="muted">Commit-reveal voting on Ethereum</p>
      </div>

      <div className="connect">
        {account ? (
          <div className="account">
            <RoleBadge isAdmin={isAdmin} me={me} />
            <code title={account}>{localLabel ? `${localLabel} · ` : ""}{short(account)}</code>
            {mode === "wallet" && (
              <button className="ghost" onClick={onDisconnect}>
                Disconnect
              </button>
            )}
          </div>
        ) : (
          <button onClick={onConnectWallet}>Connect MetaMask</button>
        )}

        {IS_LOCAL_CHAIN && locals.length > 0 && (
          <label className="local-pick">
            <span className="muted">Local test account</span>
            <select
              value={mode === "local" ? account : ""}
              onChange={(e) => onSelectLocal(e.target.value)}
            >
              <option value="">—</option>
              {locals.map((l) => (
                <option key={l.address} value={l.address}>
                  {l.label} ({short(l.address)})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </header>
  );
}
