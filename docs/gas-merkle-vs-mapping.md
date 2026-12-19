# Gas: Merkle whitelist vs mapping whitelist

Measured with `npm run bench` on Hardhat's in-process network.
Each row deploys one election with `n` voters and records one `commitVote` from a registered voter.
Block gas limit: 60000000.
Transaction gas cap (EIP-7825): 16777216.

| n | mapping deploy | merkle deploy | mapping commit | merkle commit | proof length |
| --- | --- | --- | --- | --- | --- |
| 3 | 876644 | 889452 | 72026 | 72317 | 2 |
| 50 | 1961228 | 889452 | 72026 | 75375 | 6 |
| 100 | 3115226 | 889452 | 72026 | 76114 | 7 |
| 200 | 5423460 | 889440 | 72026 | 76875 | 8 |
| 500 | 12348955 | 889464 | 72026 | 77618 | 9 |
| 1000 | exceeds tx gas cap (EIP-7825, 16,777,216) | 889464 | n/a (no deployment) | 78373 | 10 |
| 2000 | create initcode size limit | 889464 | n/a (no deployment) | 79138 | 11 |

Approximate cost: mapping deploy ~23083 gas per extra voter; Merkle commit ~758 gas per extra proof element.
Maximum mapping voter count: floor((16777216 - 807395) / 23083) = 691.
Merkle deploy cost does not depend on n.
