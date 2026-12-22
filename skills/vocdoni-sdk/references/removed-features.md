# `references/removed-features.md` — SDK features the chain or the SaaS dropped

Companion to the [[vocdoni-sdk]] skill. Use this when old `@vocdoni/sdk` code calls something the chain or the SaaS dropped.

The chain is now [[vocdoni-sequencer]]. A removed route answers HTTP 410 with API code 4067 and the message `endpoint removed: <METHOD> <path>: <reason>`. The full route list lives in [[vocdoni-sequencer]]'s `references/removed-routes.md`; do not copy it here.

| SDK API | Symptom | Section |
| --- | --- | --- |
| `electionType: { anonymous: true }` | census publish returns 410 | [Anonymous election flag](#anonymous-election-flag) |
| `AnonymousVote`, circuits, SIK and ZK services | `/siks/*` or `/chain/info/circuit` return 410 | [Anonymous voting classes](#anonymous-voting-classes) |
| `sik`, `password`, `temporarySecretIdentity` | silently ignored | [SIK options](#sik-options) |
| `VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus` | every Census3 call fails (HTTP 404 on PROD, DNS error on DEV/STG) | [Census3](#census3) |
| `RemoteSigner` against the SaaS | signing fails | [RemoteSigner](#remotesigner) |
| `@vocdoni/sdk` 0.8.3 and older | paginated or count calls return 410 | [Old SDK and upgrading to 0.10.0](#old-sdk-and-upgrading-to-0100) |
| `EnvOptions.STG` faucet | Can fail its TLS handshake | [STG faucet](#stg-faucet) |
| CSP elections on 0.10.0 with `blind-csp` older than v0.2.0 | votes fail signature verification | [CSP salt (blind-csp)](#csp-salt-blind-csp) |

## Anonymous election flag

**`electionType: { anonymous: true }`** with `createElection`

**What happens now:** the census publish to `POST /censuses/zkweighted` returns 410. A pre-published anonymous census is rejected with `anonymous process not supported`.

**Do instead:**

- Drop the flag.
- For voter privacy, use a `CspCensus` with blind signatures (`csp.md`). This is what the Vocdoni SaaS calls anonymous voting.
- To hide ballots until the end, add `secretUntilTheEnd`.
- For ZK voting, use [[davinci-sdk]].

## Anonymous voting classes

**`AnonymousVote`, `client.fetchCircuits()` / `setCircuits()`, `anonymousService.fetchAccountSIK()` / `hasRegisteredSIK()` / `fetchZKProof()`, `CensusType.ANONYMOUS`**

**What happens now:** these call `/chain/info/circuit` or `/siks/*`, which answer 410. `submitVote` on an anonymous election fails the same way.

**Do instead:** delete the code paths. Use the CSP flow in `csp.md`.

## SIK options

**`createAccount({ sik, password })`, `AccountData.sik`, `Election.from({ temporarySecretIdentity })`**

**What happens now:** no-ops. The chain ignores `tx.SIK`, the account JSON has no `sik` field, and `tempSIKs` is never read. `createAccount()` still spends one extra wallet signature and a Poseidon hash on the SIK.

**Do instead:** pass `createAccount({ sik: false })` to skip the signature, and remove the other options. The next `@vocdoni/sdk` release drops the `sik` option; remove the argument when you upgrade past 0.10.0.

## Census3

**`VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus`**

**What happens now:** Census3 is shut down. Every `VocdoniCensus3Client` call fails: PROD (`census3.vocdoni.io`) answers HTTP 404, and the DEV and STG Census3 hosts do not resolve (DNS error). The chain does not reject these censuses: `TokenCensus` and `StrategyCensus` publish as `CensusType.WEIGHTED` (origin `OFF_CHAIN_TREE_WEIGHTED`), which it accepts. The failure is the Census3 call that feeds them.

**Do instead:** snapshot the holders yourself (indexer, explorer or RPC) and build a `WeightedCensus` with the balances as `bigint` weights.

## RemoteSigner

**`RemoteSigner` against the Vocdoni SaaS**

**What happens now:** `/auth/login` and `/auth/refresh` still work, but saas-backend removed `/transactions` and `/transactions/message` in October 2026, so signing fails.

**Do instead:**

- Sign with a local `Wallet`.
- Or move to [[vocdoni-integrator-sdk]], which talks to the SaaS API.
- `RemoteSigner` works only against a self-hosted service that implements the five routes it calls: `/auth/login`, `/auth/refresh`, `/auth/addresses`, `/transactions`, `/transactions/message`.

## Old SDK and upgrading to 0.10.0

**`@vocdoni/sdk` 0.8.3 and older on paginated or count calls** (`/accounts/page/…`, `/elections/{id}/votes/count`, …)

**What happens now:** 410 with code 4067.

**Do instead:** upgrade to `@vocdoni/sdk` 0.10.0. When you upgrade, also check:

- Code that used the `cspSign` result as a string must pass the object to `cspVote`, or read `.signature` from it. `new CspVote` still takes the string.
- An explicit weight of `0n` now throws. Omit the weight to reuse the one the CSP signed.
- CSP elections now publish as `OFF_CHAIN_CA_V2`, so the CSP must derive the V2 salt: use `vocdoni/blind-csp` v0.2.0 or later. See [CSP salt (blind-csp)](#csp-salt-blind-csp).
- Details and examples are in `csp.md`.

## STG faucet

**`EnvOptions.STG` with `createAccount()` and no `faucetPackage`**

**What happens now:** the STG faucet (`api-stg.faucet.vocdoni.net`) can fail its TLS handshake. When it works, STG needs no special handling.

**Do instead:** if the STG faucet fails (for example a TLS handshake error from `api-stg.faucet.vocdoni.net`), use `EnvOptions.DEV` for testing, or pass a `faucetPackage` signed by a funded account.

## CSP salt (blind-csp)

**CSP elections created with `@vocdoni/sdk` 0.10.0 against `vocdoni/blind-csp` older than v0.2.0**

**What happens now:** 0.10.0 publishes CSP censuses as `OFF_CHAIN_CA_V2`, which is verified with the V2 salt. `blind-csp` releases before v0.2.0 sign with the legacy salt, so votes fail signature verification.

**Do instead:**

- Upgrade `blind-csp` to v0.2.0 or later. It derives the V2 salt for these elections, but signs weight 1 for every voter, so it serves unweighted votes only.
- For weighted votes, `@vocdoni/sdk` needs a CSP that implements the blind-csp API and signs per-voter weights with the V2 salt. The Vocdoni SaaS CSP signs weights but is reached through [[vocdoni-integrator-sdk]], not this SDK (see `csp.md`).
- Last resort, for a CSP you cannot upgrade: pin `@vocdoni/sdk` 0.9.x, only for non-sensitive, unweighted elections. It creates legacy `OFF_CHAIN_CA` elections, which the chain accepts with a deprecation warning and plans to reject. Their salt is `processID[:20]` (chain ID plus organisation address prefix), shared by every election of the organisation, so a blind signature for one election also verifies on the others, and the salt does not bind the vote weight.
