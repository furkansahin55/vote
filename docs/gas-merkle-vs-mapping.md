# Gas: Merkle whitelist vs mapping whitelist

Measured with `npm run bench` on Hardhat's in-process network.
Each row deploys one election with `n` voters and records one `commitVote` from a registered voter.
Block gas limit: 60000000.

| n | mapping deploy | merkle deploy | mapping commit | merkle commit | proof length |
| --- | --- | --- | --- | --- | --- |
| 3 | 876644 | 889440 | 72026 | 72327 | 2 |
| 50 | 1961264 | 889452 | 72026 | 75385 | 6 |
| 100 | 3115238 | 889452 | 72026 | 76116 | 7 |
| 200 | 5423364 | 889452 | 72014 | 76875 | 8 |
| 500 | 12348871 | 889464 | 72026 | 77626 | 9 |
| 1000 | exceeds block gas limit | 889452 | exceeds block gas limit | 78397 | 10 |
| 2000 | exceeds block gas limit | 889464 | exceeds block gas limit | 79188 | 11 |

Approximate cost: mapping deploy ~23083 gas per extra voter; Merkle commit ~762 gas per extra proof element.
