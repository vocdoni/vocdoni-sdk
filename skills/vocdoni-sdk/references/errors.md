# `references/errors.md` — Common errors and gotchas

Companion to the [[vocdoni-sdk]] skill. Use this when debugging a thrown error or a flow that hangs / produces a wrong result. The errors are grouped by where they originate.

## Client / setup errors

| Symptom                                          | Likely cause                                                                       | Fix                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `No wallet set`                                  | You called a method that signs, but `client.wallet` is null.                       | Set `client.wallet = …` or pass `{ wallet }` in the options object.                  |
| `No election set`                                | Voting/inspection method without `electionId`.                                     | Call `client.setElectionId(id)` or pass `{ electionId }`.                            |
| `No URL set`                                     | API base URL is missing — `env` and `api_url` both unset (rare).                   | Pass `env: EnvOptions.DEV` (or whichever) to the constructor.                        |
| `Account is archived`                            | `fetchAccount(address)` on an archived account.                                    | Use `fetchAccountInfo` instead (returns archived accounts too).                       |

## Account errors

| Symptom                                                                     | Likely cause                                                            | Fix                                                                                |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `Invalid faucet package`                                                    | `faucetPackage` is not base64 of the JSON `{ "faucetPayload", "signature" }`, e.g. the base64 of the raw protobuf. | Re-fetch the package, or wrap it as `accounts.md` shows; verify with `parseFaucetPackage`. |
| ``A faucet package is required: pass `faucetPackage` (as handed out by the Vocdoni SaaS backend or the sequencer)`` | A new account (`createAccount`, `createAccountInfo`), `collectFaucetTokens()` or `fetchFaucetPayload()` without a package, on a client without `faucet.url`. There is no default faucet. | Pass a faucet package issued for the wallet's address, or set `faucet: { url }` to a faucet you run (`accounts.md`). |
| DNS error (`ENOTFOUND`) on a Vocdoni faucet host, on 0.10.0 and older         | Those releases default `faucet.url` to hosts that no longer resolve.    | Pass a `faucetPackage`, or your own `faucet.url`.                                  |
| TypeScript rejects `sik` or `password` in `createAccount(…)`                | After 0.10.0 `createAccount` takes only `account` and `faucetPackage`.  | Remove both options (`removed-features.md`).                                       |
| `Time out waiting for transaction: …` during `createAccount`                | Wallet not funded, or chain congested.                      | Retry; bump `tx_wait.attempts`.                                                    |

## Election creation errors

The `Invariant failed: …` messages come from `tiny-invariant`. In a production build (`NODE_ENV=production`) it drops the text and throws a bare `Invariant failed`.

| Symptom                                                  | Likely cause                                                                                                              | Fix                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `Invariant failed: The end date cannot be prior to the start date` | `endDate` is not after `startDate`.                                                                             | Set `endDate > startDate`; or omit `startDate`.                                              |
| `Invariant failed: Title is not set`                     | `title.default` is empty.                                                                                                 | Always set `title` (string or `{ default: '…' }`).                                            |
| `Invariant failed: Invalid census`                       | Passed something that isn't a `Census` subclass.                                                                          | Pass a `PlainCensus` / `WeightedCensus` / etc.                                                |
| `Invariant failed: Maximum census size cannot be zero or negative` | `maxCensusSize` is `0` or negative.                                                                              | Set to `census.size`, omit, or ≥ 1.                                                           |
| `CSP Census needs a max census size set in the election` | A `CspCensus` election without `maxCensusSize`.                                                                           | Set `maxCensusSize` to the most voters the election accepts.                                  |
| `Anonymous elections are not supported`                  | `electionType.anonymous = true` (after 0.10.0; thrown before anything is sent).                                           | Drop the flag. See `removed-features.md`.                                                     |
| `This type of election can only have one question`       | Called `addQuestion` more than once on an Approval/MultiChoice/Budget/Quadratic election.                                  | Add a single question; use base `Election` for multi-question polls.                          |
| ``Invariant failed: Field `sdk` is restricted in metadata`` | You tried to put `meta: { sdk: … }`.                                                                                       | Use a different key; `sdk` is auto-populated unless `addSDKVersion: false`.                   |
| Insufficient balance for election                        | `client.estimateElectionCost(election) > account.balance`.                                                                | Collect a faucet package with `collectFaucetTokens(pkg)`; reduce `maxCensusSize`/duration.                                |
| `Time out waiting for transaction: …` during create      | Chain accepting the tx slow; or wallet not funded; or someone else won the nonce race.                                    | Retry; bump `tx_wait.attempts`; for many-elections-in-a-row, serialise.                       |

## Voting errors

| Symptom                                              | Likely cause                                                                                                                                      | Fix                                                                                                            |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Vote rejected with "not in census"                   | `client.wallet.address` is not in the census.                                                                  | `await client.isInCensus()` first.                                  |
| Vote rejected with "election not ready"              | Election is not yet `ONGOING`; you submitted too fast after `createElection`.                                                                     | Poll `fetchElection(id).status` until `ONGOING` (block time ~10–13 s; budget ~30 s after create).               |
| `Invalid number of choices`, `Invalid choice value`, `Choices are not unique`, `Too much budget spent`, `Not full budget used` | `election.checkVote(vote)` found that the ballot breaks the election's rules. `submitVote` does not call it: it sends the ballot unchecked and the chain enforces the rules. | Read `election-types.md` for the variant's shape; call `election.checkVote(vote)` before `submitVote`. |
| `Memo cannot be longer than 256 bytes`               | Vote memo is over 256 UTF-8 bytes.                                                                                                                | Shorten it. Memos are public, even on `secretUntilTheEnd` elections.                                           |
| `Vote already submitted`                             | `maxVoteOverwrites` exhausted.                                                                                                                    | Check `votesLeftCount` first; raise `maxVoteOverwrites` if you want changeable votes.                          |
| `Anonymous voting is not supported`                  | `submitVote` on an anonymous election (after 0.10.0). `votesLeftCount` is `0` and `isAbleToVote` is `false` for it.                               | The SDK cannot vote on it. See `removed-features.md`.                                                          |
| `The poll vote envelope could not be generated: <reason>` | The vote could not be built. After 0.10.0 the message ends with the reason and the original error is in `cause`.                             | Look up `<reason>`; the CSP ones are in "CSP errors".                                                          |

## Census creation / publishing errors

| Symptom                                          | Likely cause                                                                       | Fix                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Census creation hangs                            | Default polling exhausted on a large census.                                       | Increase `client.censusService.async.wait` or call `createCensus` synchronously.      |
| `isAddress(...) === false` on `add`              | Address malformed.                                                                 | Use `getAddress(...)` from ethers to normalise.                                       |
| `weight` validation fails                        | Passed a `number` instead of `bigint`.                                             | Use `BigInt(123)` or `123n`.                                                          |
| `fetchProof` throws "not found"                  | Address not in census; or census not yet published.                                | Add address before publishing; await publish completion.                              |

## Status / fetching errors

| Symptom                                  | Likely cause                                                                                  | Fix                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `results` is empty after vote            | `secretUntilTheEnd = true` — votes encrypted until election ends.                              | Wait until `status === ENDED` / `RESULTS`.                                       |
| Metadata appears as `<redacted>`         | `electionType.metadata.encrypted = true` and you didn't pass the password.                    | `fetchElection(id, '<password>')`.                                               |
| `status === PROCESS_UNKNOWN`             | Wrong electionId or wrong env.                                                                | Verify the ID; confirm same env you created on.                                  |

## CSP errors

| Symptom                                  | Likely cause                                                                                  | Fix                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `cspStep` 4xx / 5xx                      | CSP refuses; the auth payload was wrong.                                                      | Read the CSP's docs; check `cspInfo()` for required schema.                       |
| Vote rejected with "invalid signature"   | `CspCensus.publicKey` doesn't match what the CSP signed with.                                  | Re-confirm the public key; rebuild the election.                                  |
| Votes fail signature verification on an election built with SDK 0.10.0 or newer | The CSP signs with the legacy salt (a `vocdoni/blind-csp` release older than v0.2.0, or a custom CSP), or signed a different weight than the vote carries (blind-csp always signs weight 1). | Upgrade the CSP to derive the V2 salt (`blind-csp` v0.2.0 or later), and pass a weight only if the CSP authorised it. Pinning `@vocdoni/sdk` 0.9.x does not repair an existing election and affects only elections created afterwards, and only for non-sensitive, unweighted elections; it has a security caveat (`removed-features.md#csp-salt-blind-csp`). |
| `cspSign` throws on later election       | Token expired or already used.                                                                | Re-run the full auth flow.                                                        |
| `Invalid CSP signature: expected a hex string; pass the object returned by cspSign to cspVote instead` | `cspSign` result passed to `new CspVote`. | Pass the object to `client.cspVote`, or pass `.signature` to `new CspVote`.     |
| `Invalid CSP signature: expected a hex string or the object returned by cspSign` | `client.cspVote` got an object without a string `signature`. | Pass the `cspSign` result unchanged, or a `{ signature, weight }` with a hex string. |
| `Vote weight (X) does not match the weight signed by the CSP (Y)` | `cspVote` got a weight other than the one `cspSign` signed. | Pass the same weight to both, or omit it from `cspVote` to reuse the signed weight. |
| `Vote weight must be an integer in the range [1, 2^160)` | Weight is 0, negative, fractional or too large. | Use a bigint in [1, 2^160). An explicit `0n` throws too.                        |
| `Unknown CSP proof type: <name>` | The CSP's sign response has a `proofType` that is not `ECDSA`, `ECDSA_PIDSALTED`, `ECDSA_BLIND` or `ECDSA_BLIND_PIDSALTED`. | Fix the CSP; the SDK does not guess a type. |
| `CSP response has weightKey without weightCertificate or vice versa` | The CSP's sign response has only one of the two fields. | Fix the CSP: a weight certificate needs both. |
| `The proof_type (X) conflicts with the proof type dictated by the CSP (Y). Omit proof_type to use the CSP's.` | `cspVote` got a `proof_type` other than `signature.proofType`. | Omit `proof_type`. |
| `A weight certificate is only valid on an ECDSA_BLIND proof: omit proof_type or pass ECDSA_BLIND` | `cspVote` got a signature with a weight certificate and another `proof_type`. From `submitVote` the message stops at `proof`: either a `CspVote` built by hand has a certificate and another type, or the CSP returned a certificate and dictated a `proofType` other than `ECDSA_BLIND` (`cspVote` checks only an explicit `proof_type`). | Omit `proof_type`, or pass `CspProofType.ECDSA_BLIND`. If the CSP dictated the type, fix the CSP: a weight certificate goes with `ECDSA_BLIND`. |
| `OFF_CHAIN_CA_V3_BLIND elections require the weight certificate returned by cspSign: pass the object returned by cspSign to cspVote instead of a plain signature string` | The vote was built from the bare signature string, so it has no weight certificate. | Pass the `cspSign` result to `cspVote` unchanged (`csp.md`, "V3 CSP elections"). |
| `A weight certificate is only valid on OFF_CHAIN_CA_V3_BLIND elections, not on <origin>` | The vote carries a weight certificate, but the election has another census origin. | Use the signature `cspSign` returned for this election. |
| `Invalid weight certificate: …` | The certificate is not `{ weightKey, signature }` with hex strings of 33 and 65 bytes; typically it was damaged when rebuilt from JSON. | Pass the certificate from `cspSign` unchanged. |

`submitVote` throws the last three, and its form of the `ECDSA_BLIND` one, while it builds the vote, so they arrive as `The poll vote envelope could not be generated: <reason>`. The rows from `Unknown CSP proof type` down exist only after 0.10.0.

## Removed by the chain or the SaaS

| Symptom                                                                 | Likely cause                                                       | Fix                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `endpoint removed: <METHOD> <path>: <reason>` (code 4067)               | Old SDK calling a route the chain dropped.                         | Upgrade `@vocdoni/sdk`; `removed-features.md` names the replacement.                 |
| `anonymous process not supported`; HTTP 410 when the anonymous census is published | `electionType.anonymous = true` on 0.10.0 and older. After 0.10.0 the SDK throws `Anonymous elections are not supported` instead. | Drop the flag. See `removed-features.md`. |
| `VocdoniCensus3Client` call fails with HTTP 404 (PROD) or a DNS `ENOTFOUND` error (DEV/STG) | Census3 is shut down (0.10.0 and older; after 0.10.0 the class is not exported). | Build a `WeightedCensus` from a snapshot of the holders, with bigint weights (`removed-features.md`). |
| An import of `AnonymousVote`, `VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus` or `WalletAPI` does not resolve | Releases after 0.10.0 do not export them. | `removed-features.md` names the replacement for each. |
| Signing calls fail against the Vocdoni SaaS (`RemoteSigner`)            | The SaaS removed `/transactions*` in October 2026.                 | Sign with a local `Wallet`, or run your own signer service.                          |

## General debugging checklist

1. **Confirm env.** `client.url` and `client.explorerUrl` should match what you expect.
2. **Confirm signer.** `await client.wallet.getAddress()` returns the address you think.
3. **Confirm electionId is set.** `client.electionId`.
4. **Confirm election is ready before voting.** `(await client.fetchElection(id)).status === ElectionStatus.ONGOING`.
5. **Confirm voter is in census.** `await client.isInCensus()`.
6. **Confirm vote shape locally.** `(await client.fetchElection(id)).checkVote(vote)` — throws with a clear message before paying for the tx.
7. **Match account balance vs election cost.** `await client.estimateElectionCost(election)` ≤ `(await client.fetchAccountInfo()).balance`.

## Cross-references

- `client.md` — env and `tx_wait` tuning.
- `accounts.md` — faucet packages, balance.
- `elections.md`, `election-types.md` — election shape.
- `voting.md` — the check methods listed above.
- `csp.md` — CSP-specific failure modes.
- `removed-features.md` — dropped features (anonymous voting, Census3, SIKs, `WalletAPI`, the default faucet, `RemoteSigner` against the SaaS).
