import { useCallback, useEffect, useRef, useState } from "react";
import {
  connectedWalletSigner,
  deployment,
  iface,
  IS_LOCAL_CHAIN,
  localAccounts,
  localSigner,
  readContract,
  readProvider,
  walletSigner,
  writeContract,
} from "./lib/chain.js";
import { explainError } from "./lib/errors.js";
import { opensCommitment, restoreBallot } from "./lib/commitment.js";
import { proofFor, voterTree } from "./lib/merkle.js";
import Header from "./components/Header.jsx";
import PhaseTrack from "./components/PhaseTrack.jsx";
import VoterPanel from "./components/VoterPanel.jsx";
import AdminPanel from "./components/AdminPanel.jsx";
import Results from "./components/Results.jsx";
import AuditLog from "./components/AuditLog.jsx";

async function loadElection() {
  const [phase, candidates, voterCount, totalCommits, totalReveals, admin, merkleRoot] = await Promise.all([
    readContract.phase(),
    readContract.getCandidates(),
    readContract.voterCount(),
    readContract.totalCommits(),
    readContract.totalReveals(),
    readContract.admin(),
    readContract.merkleRoot(),
  ]);
  const results = phase === 0n ? null : (await readContract.getResults()).map(Number);

  const [commits, reveals] = await Promise.all([
    readContract.queryFilter("VoteCommitted", deployment.deployBlock),
    readContract.queryFilter("VoteRevealed", deployment.deployBlock),
  ]);

  return {
    phase: Number(phase),
    candidates: [...candidates],
    voterCount: Number(voterCount),
    totalCommits: Number(totalCommits),
    totalReveals: Number(totalReveals),
    admin,
    merkleRoot,
    results,
    commits: commits.map((e) => ({ voter: e.args.voter, commitment: e.args.commitment, block: e.blockNumber })),
    reveals: reveals.map((e) => ({
      voter: e.args.voter,
      candidate: Number(e.args.candidate),
      secret: e.args.secret,
    })),
  };
}

async function loadMe(account) {
  const [isVoter, ballot] = await Promise.all([
    readContract.isVoter(account, proofFor(account)),
    readContract.ballots(account),
  ]);
  return {
    isVoter,
    committed: ballot.commitment !== "0x" + "0".repeat(64),
    commitment: ballot.commitment,
    revealed: ballot.revealed,
  };
}

export default function App() {
  const [election, setElection] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState(null);
  const [mode, setMode] = useState(null); // "local" | "wallet"
  const [locals, setLocals] = useState([]);
  const [me, setMe] = useState(null);
  const [ballot, setBallot] = useState(null);

  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [wrongNetwork, setWrongNetwork] = useState(false);

  // Must stay above the refresh effect, which reads the ref.
  const shownAccount = useRef(null);
  useEffect(() => {
    shownAccount.current = account;
    setMe(null);
    setBallot(null);
  }, [account]);

  const refresh = useCallback(async () => {
    try {
      const nextElection = await loadElection();
      const nextMe = account ? await loadMe(account) : null;
      if (shownAccount.current !== account) return;

      setElection(nextElection);
      setLoadError(null);
      setMe(nextMe);
      // Without browser storage, the ballot in memory is the only copy.
      const stored = nextMe?.committed
        ? restoreBallot(deployment.chainId, deployment.address, account, nextMe.commitment)
        : null;
      setBallot((b) => stored ?? (nextMe && opensCommitment(b, nextMe.commitment, account) ? b : null));
    } catch (e) {
      if (shownAccount.current === account) setLoadError(explainError(e, iface));
    }
  }, [account]);

  // Initial load + refresh on every new block.
  useEffect(() => {
    refresh();
    const onBlock = () => refresh();
    readProvider.on("block", onBlock);
    return () => {
      readProvider.off("block", onBlock);
    };
  }, [refresh]);

  useEffect(() => {
    if (IS_LOCAL_CHAIN) localAccounts().then(setLocals).catch(() => setLocals([]));
  }, []);

  useEffect(() => {
    setNotice(null);
  }, [account, mode]);

  // MetaMask account switch.
  useEffect(() => {
    if (mode !== "wallet" || !window.ethereum) return;
    const onChange = async (accounts) => {
      if (!accounts.length) return disconnect();
      const s = await connectedWalletSigner(accounts[0]);
      setSigner(s);
      setAccount(await s.getAddress());
    };
    window.ethereum.on("accountsChanged", onChange);
    return () => window.ethereum.removeListener("accountsChanged", onChange);
  }, [mode]);

  // MetaMask network switch. Always rebuild the signer: a BrowserProvider
  // created before the change throws "network changed" on the next write.
  useEffect(() => {
    if (mode !== "wallet" || !window.ethereum || !account) return;
    const onChainChanged = async (chainId) => {
      const s = await connectedWalletSigner(account);
      setSigner(s);
      setWrongNetwork(Number(chainId) !== deployment.chainId);
      setNotice(null);
    };
    window.ethereum.on("chainChanged", onChainChanged);
    return () => window.ethereum.removeListener("chainChanged", onChainChanged);
  }, [mode, account]);

  async function connectWallet() {
    try {
      const s = await walletSigner();
      setSigner(s);
      setAccount(await s.getAddress());
      setMode("wallet");
      setWrongNetwork(false);
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e, iface) });
    }
  }

  async function connectLocal(address) {
    if (!address) return disconnect();
    try {
      setSigner(await localSigner(address));
      setAccount(address);
      setMode("local");
      setWrongNetwork(false);
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e, iface) });
    }
  }

  function disconnect() {
    setSigner(null);
    setAccount(null);
    setMode(null);
    setWrongNetwork(false);
  }

  /** Send a transaction, wait for it, report the outcome in plain words. */
  async function send(label, successText, fn) {
    if (wrongNetwork) return false;
    setBusy(label);
    setNotice(null);
    try {
      const tx = await fn(writeContract(signer));
      await tx.wait();
      setNotice({ kind: "ok", text: successText });
      await refresh();
      return true;
    } catch (e) {
      setNotice({ kind: "error", text: explainError(e, iface) });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const isAdmin = account && election && account.toLowerCase() === election.admin.toLowerCase();
  const localLabel = locals.find((l) => l.address.toLowerCase() === account?.toLowerCase())?.label;

  return (
    <div className="page">
      <Header
        account={account}
        mode={mode}
        locals={locals}
        localLabel={localLabel}
        isAdmin={isAdmin}
        me={me}
        onConnectWallet={connectWallet}
        onSelectLocal={connectLocal}
        onDisconnect={disconnect}
      />

      {!voterTree && (
        <div className="notice error" role="alert">
          This deployment has no voter list. Run npm run deploy again.
        </div>
      )}

      {loadError && (
        <div className="notice error" role="alert">
          {loadError}
        </div>
      )}

      {election && (
        <main className="grid">
          <section className="card span-2">
            <PhaseTrack phase={election.phase} />
            <dl className="stats">
              <div>
                <dt>Registered voters</dt>
                <dd>{election.voterCount}</dd>
              </div>
              <div>
                <dt>Sealed votes</dt>
                <dd>{election.totalCommits}</dd>
              </div>
              <div>
                <dt>Revealed</dt>
                <dd>{election.totalReveals}</dd>
              </div>
            </dl>
          </section>

          {wrongNetwork && (
            <div className="notice span-2 error" role="alert">
              Your wallet is on a different network. Switch to chain {deployment.chainId} or reconnect.
            </div>
          )}

          {notice && (
            <div className={`notice span-2 ${notice.kind}`} role="status">
              {notice.text}
            </div>
          )}

          {account ? (
            <>
              {isAdmin && (
                <AdminPanel election={election} busy={busy} send={send} />
              )}
              {!isAdmin && (
                <VoterPanel
                  key={`${mode}:${account}`}
                  election={election}
                  account={account}
                  me={me}
                  ballot={ballot}
                  setBallot={(b) => {
                    if (shownAccount.current === account) setBallot(b);
                  }}
                  busy={busy}
                  send={send}
                  setNotice={setNotice}
                />
              )}
            </>
          ) : (
            <section className="card">
              <h2>Connect to take part</h2>
              <p className="muted">
                Voters and the administrator connect a wallet. Observers can follow the election
                and verify every vote below without connecting.
              </p>
            </section>
          )}

          <Results election={election} />
          <AuditLog election={election} />
        </main>
      )}

      <footer className="footer muted">
        Contract <code>{deployment.address}</code> · chain {deployment.chainId}
      </footer>
    </div>
  );
}
