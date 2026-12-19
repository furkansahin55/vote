# MetaMask manual test checklist

Run the app, then work through each row. Leave Result and Screenshot empty until the check is done.

| Step | Expected | Result | Screenshot |
| --- | --- | --- | --- |
| a. Add the Hardhat Local network through the page, chain 31337. | MetaMask offers or switches to Hardhat Local (`http://127.0.0.1:8545`, chain id 31337). | | |
| b. Import Admin, Voter 1–3 and Outsider from the `npm run chain` output. | The five accounts appear in MetaMask and can be selected. | | |
| c. Voter 1–3 commit, with the MetaMask signature window visible. | Each voter signs a commit; the page shows the vote as sealed. | | |
| d. Results are hidden during Commit. | The Results card says votes are hidden while voting is open. | | |
| e. Admin starts reveal, and Voter 1–3 reveal. | Phase becomes Reveal; each voter can reveal the stored choice. | | |
| f. Admin finishes. Choices 0, 1, 0 give Alice 2, Bob 1, Carol 0. | Results show Alice 2, Bob 1, Carol 0. | | |
| g. Outsider commit is rejected with "not on the voter list". | The page shows that this address is not on the voter list. | | |
| h. A second vote is rejected. | The page shows that this address has already voted. | | |
| i. A wrong secret is rejected. | The page shows that the candidate and secret do not match the sealed vote. | | |
| j. Cancelling in MetaMask shows "You cancelled the transaction". | The page shows "You cancelled the transaction in your wallet." | | |
| k. Switching the MetaMask account mid-session: the page follows without a new prompt. | The header updates to the new account; MetaMask does not ask to connect again. | | |
| l. Switching the MetaMask network: the wrong-network notice appears. | The page shows "Your wallet is on a different network. Switch to chain 31337 or reconnect." Writes stay blocked until reconnect. | | |
| m. Download the secret file, clear localStorage, upload the file, and reveal successfully. | After upload, reveal succeeds and the vote is counted. | | |
| n. Restart the chain and redeploy: the nonce message appears, and voting works after clearing activity data. | The page shows the nonce / Clear activity tab data message; after clearing, a commit succeeds. | | |
