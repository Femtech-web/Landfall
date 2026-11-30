# Recovery

Every intent ends settled on QIE or refunded on the chain you paid from. None of the recovery paths needs Landfall's website, relayer or filler.

| You have | Do this |
|---|---|
| The same browser | Open **Activity**. Sessions resume where they stopped; a claim that may already have been broadcast is retried. |
| The recovery file | Import it on **Recover**, in any browser, or run `landfall recover --network mainnet --file <file>` from a terminal. The file is verified before use. |
| Only your address | Search it on **Recover**, or run `landfall locks --network mainnet --depositor <address>`. Every lock appears with its status. An expired lock can be refunded by anyone with `landfall refund --network mainnet --id <intent id> --payer-key-file <key json>`, from any account with gas. |
| Nothing at all | A keeper refunds expired locks automatically, keeping at most the tip you signed. |

## What the recovery file contains

The intent, the secret and the one-time claim key, in one JSON file. Anyone holding it can finish your intent. Finishing only ever pays your side, so the worst a thief could do is settle the intent for you. Keep the file private anyway, and delete it once the intent has landed.

## Why nothing can get stuck

- Before the reveal, the USDC can only go back to you, from `srcExpiry`, through a call anyone may send.
- After the reveal, the claim settles to your side whatever the application does. Your browser retries the claim, and a keeper resubmits any claim whose secret it sees on-chain.
- The filler's fill can be refunded to the filler only after the claim window. By then your claim either landed or was never revealed.
