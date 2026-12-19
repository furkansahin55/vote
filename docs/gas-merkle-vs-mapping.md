# Gas: Merkle whitelist vs mapping whitelist

Measured with `npm run bench` on Hardhat's in-process network.
Each row deploys one election with `n` voters and records one `commitVote` from a registered voter.
Block gas limit: 60000000.
Transaction gas cap (EIP-7825): 16777216.

| n | mapping deploy | merkle deploy | mapping commit | merkle commit | proof length |
| --- | --- | --- | --- | --- | --- |
| 3 | 876644 | 889452 | 72014 | 72329 | 2 |
| 50 | 1961264 | 889440 | 72026 | 75353 | 6 |
| 100 | 3115274 | 889452 | 72026 | 76102 | 7 |
| 200 | 5423388 | 889452 | 72026 | 76885 | 8 |
| 500 | 12348979 | 889464 | 72026 | 77624 | 9 |
| 1000 | exceeds tx gas cap (EIP-7825, 16,777,216) | 889464 | n/a (no deployment) | 78387 | 10 |
| 2000 | create initcode size limit | 889464 | n/a (no deployment) | 79136 | 11 |

Approximate cost: mapping deploy ~23083 gas per extra voter; Merkle commit ~756 gas per extra proof element.
Maximum mapping voter count: floor((16777216 - 807395) / 23083) = 691.
Merkle deploy cost does not depend on n.

Notes
- n = 1000 hits the EIP-7825 per-transaction gas cap (16,777,216).
- n = 2000 hits the EIP-3860 initcode size limit (49,152 bytes), because the constructor arguments alone are 2000 × 32 bytes.
- The labels are derived from the error message.
