# Architecture

This document matches the M4 code: Merkle whitelist, Docker Compose, and the
MetaMask path. It replaces the M2 architecture notes.

## Components

```mermaid
flowchart LR
  subgraph docker["Docker Compose"]
    chain["chain: Hardhat node :8545"]
    deploySvc["deploy: scripts/deploy.js"]
    frontendSvc["frontend: Vite :5173"]
    generated["volume generated: deployment.json"]
  end

  page["browser page: React + Vite"]
  metamask["MetaMask"]
  local["local test accounts: Hardhat unlocked signers"]
  voting["Voting contract: merkleRoot, ballots, voteCounts"]
  node["Hardhat node"]
  deploy["deploy script: builds voter tree"]
  published["published voter list: deployment.json to voterTree"]
  observer["observer"]

  deploySvc -->|"RPC http://chain:8545, deploy tx and receipt"| chain
  deploySvc -->|"writes address, ABI, voterTree"| generated
  generated -->|"deployment.json"| frontendSvc
  frontendSvc -->|"HTML/JS on localhost:5173"| page

  deploy -->|"builds StandardMerkleTree, root and dump"| published
  deploy -->|"Voting(candidates, root, voterCount)"| node
  node -->|"hosts the Voting bytecode and storage"| voting

  page -->|"eth_call and event queries, RPC 127.0.0.1:8545"| node
  page -->|"proofFor(account) and voterList()"| published
  page -->|"eth_requestAccounts, then signed commit/reveal/phase txs"| metamask
  page -->|"JsonRpcSigner commit/reveal/phase txs"| local
  metamask -->|"signed txs, RPC 127.0.0.1:8545"| node
  local -->|"unlocked-account txs"| node
  observer -->|"opens the page with no wallet"| page
  observer -->|"reads results, events and the published tree"| node
  observer -->|"rebuilds the root from voterTree"| published
```

The three-terminal workflow is the same graph without the Docker subgraph: the
host runs `npm run chain`, `npm run deploy`, and `npm run frontend`. Inside
Docker the deploy container reaches the chain as `http://chain:8545`. The
browser still uses `VITE_RPC_URL` (default `http://127.0.0.1:8545`).

## One election

```mermaid
sequenceDiagram
  actor Admin
  actor Voter
  participant Page as browser page
  participant Wallet as MetaMask or local signer
  participant Deploy as deploy script
  participant Node as Hardhat node
  participant Voting as Voting contract
  participant Tree as deployment.json voterTree
  actor Observer

  Admin->>Deploy: CANDIDATES, VOTERS or accounts 1-3
  Deploy->>Deploy: buildVoterTree(voters)
  Deploy->>Node: deploy Voting(candidates, tree.root, voters.length)
  Node->>Voting: constructor stores merkleRoot and voterCount
  Deploy->>Tree: write address, ABI, voterTree
  Deploy-->>Page: frontend imports deployment.json

  Voter->>Page: choose candidate
  Page->>Page: secret = 32 random bytes
  Page->>Page: commitment = keccak256(candidate, secret, voter)
  Page->>Tree: proofFor(account)
  Page->>Wallet: commitVote(commitment, proof)
  Wallet->>Voting: commitVote(commitment, proof)
  Voting->>Voting: leaf = double-hash of msg.sender, MerkleProof.verify

  Admin->>Wallet: startReveal()
  Wallet->>Voting: startReveal()

  Voter->>Page: reveal
  Page->>Wallet: revealVote(candidate, secret)
  Wallet->>Voting: revealVote(candidate, secret)
  Voting->>Voting: recompute hash, increment voteCounts

  Admin->>Wallet: finish()
  Wallet->>Voting: finish()

  Observer->>Page: open audit trail
  Page->>Tree: voterList(), recomputedRoot
  Page->>Node: merkleRoot, voterCount, VoteCommitted, VoteRevealed, getResults
  Page->>Page: rebuild root, recompute each commitment, recount
```

## Operations

Every `external` or `public` function on `Voting`, including the getters Solidity
generates for public state.

| Signature | Caller | Phase | Effect | Custom errors |
| --- | --- | --- | --- | --- |
| `admin()` | anyone | any | returns the deployer | none |
| `phase()` | anyone | any | returns `Commit`, `Reveal` or `Finished` | none |
| `merkleRoot()` | anyone | any | returns the whitelist root | none |
| `ballots(address)` | anyone | any | returns `(commitment, revealed)` | none |
| `voterCount()` | anyone | any | returns the constructor `numVoters` | none |
| `totalCommits()` | anyone | any | returns how many commits were stored | none |
| `totalReveals()` | anyone | any | returns how many reveals were counted | none |
| `commitVote(bytes32 commitment, bytes32[] proof)` | registered voter | Commit | stores the commitment, increments `totalCommits`, emits `VoteCommitted` | `WrongPhase`, `NotRegistered`, `EmptyCommitment`, `AlreadyCommitted` |
| `revealVote(uint256 candidate, bytes32 secret)` | the committing voter | Reveal | counts the vote, increments `totalReveals`, emits `VoteRevealed` | `WrongPhase`, `NoCommitment`, `AlreadyRevealed`, `InvalidCandidate`, `CommitmentMismatch` |
| `startReveal()` | admin | Commit | sets phase to Reveal, emits `PhaseChanged` | `NotAdmin`, `WrongPhase` |
| `finish()` | admin | Reveal | sets phase to Finished, emits `PhaseChanged` | `NotAdmin`, `WrongPhase` |
| `computeCommitment(uint256 candidate, bytes32 secret, address voter)` | anyone | any | returns `keccak256(abi.encodePacked(candidate, secret, voter))` | none |
| `isVoter(address account, bytes32[] proof)` | anyone | any | returns whether the proof matches `merkleRoot` for that address | none |
| `getCandidates()` | anyone | any | returns the candidate names | none |
| `getResults()` | anyone | Reveal or Finished | returns `voteCounts` | `ResultsHidden` |

The constructor is not in this table. It reverts with `NeedTwoCandidates` if
fewer than two names are given, and with `EmptyVoterList` if `root` is zero or
`numVoters` is zero. It stores `admin = msg.sender` and starts in Commit.

`commitVote` builds the leaf from `msg.sender`, never from a caller-supplied
address. `isVoter(account, proof)` is the view used by the page before a commit.

## Data

| Location | Name | Contents |
| --- | --- | --- |
| On-chain | `merkleRoot` | immutable OpenZeppelin `StandardMerkleTree` root of the voter list |
| On-chain | `voterCount` | immutable length the admin passed at deployment |
| On-chain | `candidates` | private `string[]` of candidate names |
| On-chain | `voteCounts` | private `uint256[]` tally, one slot per candidate |
| On-chain | `ballots` | `mapping(address => Ballot)` with `commitment` and `revealed` |
| On-chain | `totalCommits`, `totalReveals` | election-wide counters |
| On-chain | `admin`, `phase` | deployer address and current phase |
| Off-chain | voter list | addresses used to build the tree; published in `deployment.json` as the tree values |
| Off-chain | tree | `voterTree` dump in `frontend/src/generated/deployment.json`; the page loads it for proofs, the list, and `recomputedRoot` |

The contract never stores the voter addresses. A proof is checked against
`merkleRoot` at commit time only.

## Complexity and gas

`n` = voters, `C` = candidates. Create and commit gas are from `npm run bench`
on Hardhat's in-process network. Reveal, phase change and results are from
`npm run gas` (Hardhat gas reporter; those figures include the usual 21,000
transaction base for writes).

| Operation | Time | Measured gas |
| --- | --- | --- |
| Create | O(C) | ~889k, independent of n (bench merkle deploy 889440–889464) |
| Commit | O(log n) | ~70.8k + ~756 gas per proof element (n=3: 72,329 with 2 elements; n=2000: 79,136 with 11) |
| Reveal | O(1) | revealVote median 99494 (`npm run gas`) |
| Phase change | O(1) | startReveal 44706; finish 27651 |
| Results | O(C) | getResults 32663 (view) |
| Audit | O(events + n log n) | off-chain: rebuild the tree from the published list (`StandardMerkleTree.of` sorts the leaves), then walk commit/reveal events |

### M3 mapping design

From [gas-merkle-vs-mapping.md](gas-merkle-vs-mapping.md). Mapping deploy writes
one storage slot per voter, so cost grows with `n`. Mapping commit is a constant
~72026 because membership is a storage read. Merkle deploy stays ~889k; Merkle
commit grows with proof length.

| n | mapping deploy | merkle deploy | mapping commit | merkle commit | proof length |
| --- | --- | --- | --- | --- | --- |
| 3 | 876644 | 889452 | 72014 | 72329 | 2 |
| 500 | 12348979 | 889464 | 72026 | 77624 | 9 |
| 1000 | exceeds tx gas cap (EIP-7825, 16,777,216) | 889464 | n/a (no deployment) | 78387 | 10 |
| 2000 | create initcode size limit | 889464 | n/a (no deployment) | 79136 | 11 |

Approximate cost: mapping deploy ~23083 gas per extra voter. Maximum mapping
voter count under the EIP-7825 cap: floor((16777216 − 807395) / 23083) = **691**.
n = 2000 mapping constructor arguments alone are 2000 × 32 bytes, which hits the
EIP-3860 initcode size limit (49,152 bytes).

## Correctness

M1 asked for one local election that only registered voters can join, one vote
each, hidden choices until reveal, a correct tally, admin-controlled phases, and
a public audit. The code maps those objectives as follows.

| M1 objective | How the code guarantees it |
| --- | --- |
| Only registered voters commit | `commitVote` calls `_isVoter(msg.sender, proof)` and reverts `NotRegistered` otherwise. The leaf is always `keccak256(bytes.concat(keccak256(abi.encode(msg.sender))))`, so a copied proof fails: the copied path reconstructs the other voter's leaf, not `msg.sender`. |
| Double-hashed leaf | OpenZeppelin `StandardMerkleTree` hashes `abi.encode(account)` and hashes again. `_isVoter` uses the same double hash, which prevents second-preimage attacks that treat an internal node as a leaf. |
| One vote | a non-zero `ballots[msg.sender].commitment` reverts `AlreadyCommitted`. |
| Hidden choice during Commit | only the commitment is stored; `getResults` reverts `ResultsHidden` while `phase == Commit`. The hash includes the voter address, so a copied commitment or reveal does not match. The secret stops guessing by hashing every candidate. |
| Count only a matching reveal | `revealVote` recomputes `computeCommitment(candidate, secret, msg.sender)` and reverts `CommitmentMismatch` on any difference. |
| Unrevealed votes stay uncounted | `finish` does not tally leftover commitments. Results count `totalReveals` only. |
| Admin phases | `startReveal` and `finish` use `onlyAdmin` and `inPhase`, so phases only move Commit → Reveal → Finished. |
| `voterCount` trust | the constructor stores the admin-supplied `numVoters`. The contract never checks `totalCommits <= voterCount`, because it does not hold the list. `commits ≤ voters` therefore relies on the admin publishing a tree of that length. The audit trail checks `voterList().length === voterCount` and that `recomputedRoot === merkleRoot`. |
| Invariant `reveals ≤ commits ≤ voterCount` | each successful commit increments `totalCommits`; each successful reveal requires a prior commitment and increments `totalReveals`. Combined with an honest `voterCount` and published list, `sum(voteCounts) == totalReveals ≤ totalCommits ≤ voterCount`. Tests check this after each step. |
| Public audit | `AuditLog` rebuilds the root once at module load (`recomputedRoot`), recomputes each revealed commitment from `VoteRevealed`, and recounts against `getResults`. |

## Changes since M2

- The mapping whitelist is replaced by an immutable Merkle root. `commitVote` now takes a proof. `contracts/benchmark/VotingMapping.sol` keeps the M3 mapping contract for gas comparison only.
- Deploy publishes `voterTree` in `deployment.json`. The page loads that tree for proofs, the voter list, and a memoised root check.
- `npm run bench` records mapping vs Merkle gas, including the EIP-7825 and EIP-3860 limits.
- `docker compose up --build` starts the chain, deploys, and serves the page.
- MetaMask `chainChanged` blocks writes on the wrong network; `accountsChanged` rebuilds the signer without a second `eth_requestAccounts` prompt. A restarted local chain maps nonce errors to the Clear activity tab data instruction.
