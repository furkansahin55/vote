# Performance

Measured with `npm run perf`. Times depend on the machine, gas does not.

- Date: 2026-12-28
- Node: v26.7.0
- CPU: 13th Gen Intel(R) Core(TM) i7-13700H (20 logical cores)
- OS: Windows 11 Pro (10.0.26300, x64)

## Voter tree (off-chain)

Median of 5 runs. The proof search is linear, so the last voter in the list is the slowest case.
The tree JSON is the `tree.dump()` that the page downloads.

| voters | build tree (ms) | find proof, last voter (ms) | proof length | tree JSON (KB) |
| --- | --- | --- | --- | --- |
| 100 | 5.74 | 0.14 | 7 | 20.6 |
| 1000 | 70.07 | 0.20 | 10 | 207.0 |
| 5000 | 360.98 | 0.48 | 13 | 1035.2 |
| 10000 | 713.06 | 0.94 | 14 | 2080.1 |

## Audit by an observer

Every vote is committed and revealed. The audit reads the events, recomputes each commitment and counts
again; the script stops if the recount differs from the contract. Median of 5 runs on Hardhat's
in-process network, so reading events includes no network delay.

| votes | read events (ms) | recompute commitments (ms) | recount (ms) | total (ms) |
| --- | --- | --- | --- | --- |
| 50 | 5.60 | 1.83 | 0.01 | 7.43 |
| 200 | 20.84 | 5.63 | 0.03 | 26.50 |
| 500 | 50.96 | 13.62 | 0.07 | 64.66 |

## Gas by number of candidates

Three registered voters; one commit and one reveal for the last candidate. `getResults` is a free read
for a page; its gas only matters if another contract calls it.

| candidates | deploy | commit | reveal | getResults (estimateGas) |
| --- | --- | --- | --- | --- |
| 2 | 863356 | 72341 | 99506 | 30425 |
| 10 | 1074140 | 72341 | 99506 | 48330 |
| 50 | 2129228 | 72341 | 99506 | 137871 |
