# Sealed Vote — Blockchain-Based Voting System

Commit-reveal voting on Ethereum. Votes are submitted as hashes, so nobody can
see a choice while voting is open. After voting closes, each voter reveals
their choice and the contract checks it against the stored hash before counting.

**Status (M5):** one complete election on a local chain runs through all three
phases, Commit → Reveal → Finished, with a Merkle voter list, a browser UI,
MetaMask support and a one-command Docker setup. Contract, helper and browser
tests cover it; results and how to repeat them are in [docs/m5](docs/m5/README.md).

```
contracts/Voting.sol           smart contract (commit-reveal, Merkle whitelist, phases)
contracts/benchmark/           M3 mapping whitelist, kept only for gas comparison
scripts/lib/voterTree.js       shared Merkle tree helper (tests, deploy, bench)
test/Voting.test.js            29 contract tests (every rule + attack cases + invariant)
test/Voting.random.test.js     11 contract tests (5 seeded random elections + edge cases)
test/frontend-lib.test.js      16 tests for the page's commitment, storage and error helpers
e2e/                           23 Playwright browser tests (election, recovery, wallet)
scripts/perf.js                off-chain, audit and gas measurements
scripts/validate.js            runs every check and saves the output as evidence
docs/m5/                       M5 results and evidence
scripts/deploy.js              deploys a demo election, writes address+ABI+tree for the UI
frontend/                      React + Vite + ethers.js single-page app
```

## Setup

Requirements: **Node.js ≥ 22.10** (developed on Node 26, pinned in `.nvmrc`), npm, and
optionally MetaMask.

```bash
nvm use                 # or install Node 22+ any other way
npm run setup           # installs root (Hardhat) and frontend dependencies
```

### Run the tests

```bash
npm test                # 56 tests: contract and frontend helpers
npm run coverage        # same tests + Solidity coverage
npm run gas             # same tests + gas usage table per function
npm run bench           # mapping vs Merkle gas table; also writes docs/gas-merkle-vs-mapping.md
npm run perf            # tree, audit and candidate-count measurements; writes docs/m5/performance.md
npm run e2e:install     # once: downloads Chromium for the browser tests
npm run e2e             # 23 browser tests; starts its own chain and page
npm run validate        # test, coverage, bench, perf and e2e; saves output in docs/m5/evidence/
```

The browser tests need ports 8545 and 5173, so stop a running chain, page or Docker setup first.

### Run with Docker (one command)

```bash
docker compose up --build
```

This starts the chain, deploys the demo election and serves the page on
[http://localhost:5173](http://localhost:5173). (`npm run docker` does the same.)

The chain lives in memory. To start over: `docker compose down -v`, then
`docker compose up --build` again. (`npm run docker:down` runs the down step.)

Local test accounts and MetaMask work the same way as below: the browser talks
to RPC `http://127.0.0.1:8545` on chain id 31337.

### Run the app (three terminals)

```bash
# 1. local blockchain (keep running)
npm run chain

# 2. deploy a demo election: candidates Alice, Bob, Carol;
#    Hardhat accounts #1-#3 are voters, #0 is admin, #4 is an unregistered outsider
npm run deploy

# 3. web page on http://localhost:5173
npm run frontend
```

Custom candidates: `CANDIDATES="Yes,No" npm run deploy`.

Custom voter list: `VOTERS="0x..,0x.." npm run deploy`.

Gas comparison of the mapping and Merkle whitelists: `npm run bench` (results in [docs/gas-merkle-vs-mapping.md](docs/gas-merkle-vs-mapping.md)).

Architecture (Merkle whitelist, Docker, MetaMask): [docs/architecture.md](docs/architecture.md).

Restarting `npm run chain` wipes the chain. Run `npm run deploy` again afterwards.

### Choosing an account in the browser

- **Local test account (default for the demo):** on the local chain, a selector in the
  top-right corner lets you act as *Admin*, *Voter 1–3* or *Outsider*. These are
  Hardhat's public development accounts, unlocked by the local node, so no wallet is
  needed. The selector is only shown when the contract is on chain 31337.
- **MetaMask:** click *Connect MetaMask*. The page asks MetaMask to add/switch to the
  *Hardhat Local* network (`http://127.0.0.1:8545`, chain id 31337). Import one of
  the accounts printed by `npm run chain` to vote with it. If MetaMask complains
  about a nonce after you restart the chain, use *Settings → Advanced → Clear
  activity tab data*.

Observers need no account: the results and the audit trail are read straight from
the chain.

## How it works

1. **Commit.** The page creates a random 32-byte secret and sends only
   `h = keccak256(abi.encodePacked(candidate, secret, voterAddress))`.
   The secret is stored in the browser and can be downloaded as a file.
2. **Reveal.** The voter sends `(candidate, secret)`. The contract recomputes the
   hash; if it equals the stored commitment, the vote is counted.
3. **Finished.** No further transactions are accepted; results are final.

The voter address inside the hash stops one voter from copying another's
commitment or reveal transaction. The secret prevents guessing a vote by hashing every
candidate.

The contract stores only a Merkle root of the voter list, not one storage slot
per voter. At commit the voter sends a Merkle proof. The leaf is always built
from `msg.sender`, so copying another voter's proof fails. The full voter list
and tree are published in `frontend/src/generated/deployment.json`, so anyone
can rebuild the root and check it against the chain.

Every rule is enforced by the contract with a custom error (`NotRegistered`,
`AlreadyCommitted`, `WrongPhase`, `CommitmentMismatch`, …). The page turns these
errors into plain-English messages.

## Tests

`test/Voting.test.js` covers:

- deployment: candidates, Merkle root, admin; rejects <2 candidates; `buildVoterTree` rejects duplicate/zero/empty lists; constructor rejects an empty voter list
- the full M1 demo election, plus the case where some votes are never revealed
- commit: unregistered address, double vote, empty commitment, wrong phase, event contents
- reveal: wrong phase, wrong secret, different candidate, copied reveal from another
  voter, double reveal, no commitment, out-of-range candidate, after finish
- phase control: only admin, phases only move forward
- the M2 invariant `sum(votes) == reveals ≤ commits ≤ registered voters`, checked after each step
- hash compatibility: contract hash == the frontend's (ethers) hash
- Merkle whitelist: empty proof, copied proof, tampered proof, another voter's proof, a proof from a different election, a 256-entry tree, and JS/contract proof compatibility

`test/Voting.random.test.js` runs five elections with 20–60 voters in random order, including
double votes, false reveals and missing reveals. The seeds are fixed, so every run is the same.
It also covers copied commitments, a commit that runs out of gas, and single-voter and empty elections.

`test/frontend-lib.test.js` covers the hash, secret files, stored secrets and error messages.

`e2e/` drives the real page in Chromium against a local chain: full election, rejected votes,
lost and wrong secret files, a closed tab, an unreachable node, and a simulated wallet. The
real MetaMask extension is checked by hand: [docs/metamask-test.md](docs/metamask-test.md).

## Limitations

- Secrecy holds only while voting is open. After the Reveal phase, each revealed choice is public.
- An unrevealed vote is not counted.
- The admin is trusted for the voter list and phase changes.
- `voterCount` is supplied by the admin at deployment, so `commits ≤ voters` relies on the admin publishing a list of that length. The audit trail checks this.
