# M5: testing and validation

## Reproduce

Node.js 22.10 or newer. Ports 8545 and 5173 must be free.

```bash
npm run setup
npm run e2e:install     # once: downloads Chromium for the browser tests
npm run validate
```

`validate` runs the five steps below in order, stops at the first failure and replaces the files in
`evidence/`. Each step can also run alone with its own command. `npm run bench` and `npm run perf`
rewrite their result documents.

## Evidence

| File | Command | Shows |
| --- | --- | --- |
| [environment.txt](evidence/environment.txt) | `npm run validate` | commit, date, OS, CPU and Node version of the run |
| [test.txt](evidence/test.txt) | `npm test` | 56 contract and helper tests, with the seed and result of each random election |
| [coverage.txt](evidence/coverage.txt) | `npm run coverage` | line and statement coverage of the contracts |
| [bench.txt](evidence/bench.txt) | `npm run bench` | mapping and Merkle gas; table in [gas-merkle-vs-mapping.md](../gas-merkle-vs-mapping.md) |
| [perf.txt](evidence/perf.txt) | `npm run perf` | tree, audit and candidate-count measurements; tables in [performance.md](performance.md) |
| [e2e.txt](evidence/e2e.txt) | `npm run e2e` | 23 browser tests |
| [defects-before.txt](evidence/defects-before.txt) | `npm run e2e` with the page from before the fixes | the same 23 tests: the 7 that reproduce D1–D6 fail |
| [metamask-second-vote.png](evidence/metamask-second-vote.png) | by hand, with the real MetaMask on the local chain | a second vote from the same address is rejected |

`contracts/benchmark/VotingMapping.sol` is the old M3 contract, kept only for the gas comparison. The
tests do not cover it, so the total coverage is lower than the coverage of `Voting.sol`.

## Defects found and fixed

| Defect | Before | Now | Tests |
| --- | --- | --- | --- |
| D1 | A file that is not a secret file gave a technical error or was accepted | One clear message | `D1` in `e2e/recovery.spec.js` and `test/frontend-lib.test.js` |
| D2 | A file with a wrong secret was saved and blocked the right one | The secret is checked against the sealed vote before it is saved | `D2` in the same files |
| D3 | Closing the tab while the commit was pending lost the secret | The secret is stored before the transaction is sent | `D3` in the same files |
| D4 | A chain without the contract showed "could not decode result data" | The page asks for a new deployment | `D4` in the same files |
| D5 | An account switch removed the wrong-network warning | The warning stays until the network is right | `D5` in `e2e/wallet.spec.js` |
| D6 | Selecting an account while the node was down showed nothing | The page says the node cannot be reached | `D6` in `e2e/recovery.spec.js` |

## Not covered by automated tests

- The real MetaMask extension. The browser tests use a simulated wallet; the manual steps are in
  [metamask-test.md](../metamask-test.md).
- `docker compose up --build`, which is checked by hand.
- Browsers other than Chromium, and public networks.
