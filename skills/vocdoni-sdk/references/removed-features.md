# `references/removed-features.md` — SDK features the chain or the SaaS dropped

Companion to the [[vocdoni-sdk]] skill. Use this when old `@vocdoni/sdk` code calls something the chain or the SaaS dropped, or when upgrading the SDK.

The chain is now [[vocdoni-sequencer]]. A removed route answers HTTP 410 with API code 4067 and the message `endpoint removed: <METHOD> <path>: <reason>`. The full route list lives in [[vocdoni-sequencer]]'s `references/removed-routes.md`; do not copy it here.

`@vocdoni/sdk` 0.10.0 and older still export most of these APIs, which fail at runtime. Releases after 0.10.0 remove them, so the same code fails to compile or throws in the client. Each section gives both.

| SDK API | 0.10.0 and older | After 0.10.0 | Section |
| --- | --- | --- | --- |
| `electionType: { anonymous: true }` | census publish returns 410 | `createElection` throws | [Anonymous election flag](#anonymous-election-flag) |
| `AnonymousVote`, circuits, SIK and ZK services | `/siks/*` or `/chain/info/circuit` return 410 | not exported; voting on an anonymous election throws | [Anonymous voting classes](#anonymous-voting-classes) |
| `sik`, `password`, `temporarySecretIdentity` | silently ignored | not accepted | [SIK options](#sik-options) |
| `VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus` | every Census3 call fails (HTTP 404 on PROD, DNS error on DEV/STG) | not exported | [Census3](#census3) |
| `WalletAPI` | works; `POST /wallet/add` is deprecated on the sequencer | not exported | [WalletAPI](#walletapi) |
| Default faucet (`createAccount()` with no `faucetPackage`) | the faucet hosts do not resolve | rejects with `A faucet package is required` | [No default faucet](#no-default-faucet) |
| `RemoteSigner` against the SaaS | signing fails | signing fails | [RemoteSigner](#remotesigner) |
| `@vocdoni/sdk` 0.8.3 and older | paginated or count calls return 410 | — | [Old SDK and upgrading to 0.10.0](#old-sdk-and-upgrading-to-0100) |
| CSP elections with `blind-csp` older than v0.2.0 | votes fail signature verification (0.10.0) | votes fail signature verification | [CSP salt (blind-csp)](#csp-salt-blind-csp) |

To move code from 0.10.0 to a later release, go to [Upgrading past 0.10.0](#upgrading-past-0100).

## Anonymous election flag

**`electionType: { anonymous: true }`** with `createElection`

**0.10.0 and older:** the census publish to `POST /censuses/zkweighted` returns 410. A pre-published anonymous census is rejected with `anonymous process not supported`.

**After 0.10.0:** `createElection` throws `Anonymous elections are not supported` before anything is sent.

**Do instead:**

- Drop the flag.
- For voter privacy, use a `CspCensus` with blind signatures (`csp.md`). This is what the Vocdoni SaaS calls anonymous voting.
- To hide ballots until the end, add `secretUntilTheEnd`.
- For ZK voting, use [[davinci-sdk]].

## Anonymous voting classes

**`AnonymousVote`, `client.fetchCircuits()` / `setCircuits()`, `client.anonymousService` and its `AnonymousService` class (`fetchAccountSIK()` / `hasRegisteredSIK()` / `fetchZKProof()`), `ZkAPI`, `ChainAPI.circuits()` / `circuit()`, `CensusType.ANONYMOUS`**

**0.10.0 and older:** these call `/chain/info/circuit` or `/siks/*`, which answer 410. `submitVote` on an anonymous election fails the same way.

**After 0.10.0:** none of them is exported, and the client has no anonymous service. Anonymous elections stay readable:

- `fetchElection` returns them with `electionType.anonymous === true` and a census of type `CensusType.UNKNOWN`.
- `votesLeftCount()` returns `0` and `isAbleToVote()` returns `false`.
- `submitVote` throws `Anonymous voting is not supported` before anything is sent.
- `submitVoteSteps` no longer yields the `GET_SIGNATURE` and `CALC_ZK_PROOF` steps.

**Do instead:** delete the code paths. Use the CSP flow in `csp.md`.

## SIK options

**`createAccount({ sik, password })`, `createAccountInfo({ signedSikPayload, password })`, `AccountData.sik`, `Election.from({ temporarySecretIdentity })`**

**0.10.0 and older:** no-ops. The chain ignores `tx.SIK`, the account JSON has no `sik` field, and `tempSIKs` is never read. `createAccount()` still spends one extra wallet signature and a Poseidon hash on the SIK, unless it is called as `createAccount({ sik: false })`.

**After 0.10.0:** the options and the field do not exist. `createAccount` takes only `account` and `faucetPackage`, and asks the signer for the transaction signature only. TypeScript rejects the old options.

**Do instead:** remove them. No replacement is needed.

## Census3

**`VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus`**

**0.10.0 and older:** Census3 is shut down. Every `VocdoniCensus3Client` call fails: PROD (`census3.vocdoni.io`) answers HTTP 404, and the DEV and STG Census3 hosts do not resolve (DNS error). The chain does not reject these censuses: `TokenCensus` and `StrategyCensus` publish as `CensusType.WEIGHTED` (origin `OFF_CHAIN_TREE_WEIGHTED`), which it accepts. The failure is the Census3 call that feeds them.

**After 0.10.0:** the client, both census classes, the Census3 API modules and the `CENSUS3_URL` and `QUEUE_WAIT_OPTIONS` constants are not exported.

**Do instead:** snapshot the holders yourself (indexer, explorer or RPC) and build a `WeightedCensus` with the balances as `bigint` weights.

## WalletAPI

**`WalletAPI`, `CensusService.auth.wallet`**

**0.10.0 and older:** `CensusService` calls `POST /wallet/add` to get the bearer token for the `/censuses` routes before it creates a census. vocdoni-sequencer still answers that route, so census creation works, but marks it deprecated (`Deprecation` and `Warning` headers). The other `/wallet` routes (`GET /wallet/bootstrap`, `POST /wallet/election`, `GET /wallet/transfer/...`) return 410; `WalletAPI` never called them.

**After 0.10.0:** `WalletAPI` is not exported. `CensusService` uses a random UUID as the bearer token, and its `auth` holds only `identifier`.

**Do instead:** remove direct `WalletAPI` calls and reads of `censusService.auth.wallet`. Census creation through `createElection` or `censusService.createCensus` needs no change.

## No default faucet

**`createAccount()` with no `faucetPackage`, `collectFaucetTokens()` with no argument, `fetchFaucetPayload()`**

**0.10.0 and older:** the client fills in `faucet.url` with a Vocdoni faucet host per env. Those hosts no longer resolve, so the call fails with a DNS error.

**After 0.10.0:** `faucet.url` has no default (the internal `FAUCET_URL` constant is gone). Without it, registering a new account, `collectFaucetTokens()` and `fetchFaucetPayload()` reject with ``A faucet package is required: pass `faucetPackage` (as handed out by the Vocdoni SaaS backend or the sequencer)``. `createAccount` on an existing account is unchanged.

**Do instead:** on any release, pass a faucet package issued for the wallet's address, `createAccount({ faucetPackage })`, or set `faucet: { url }` on the client to a faucet you run. See `accounts.md`.

## RemoteSigner

**`RemoteSigner` against the Vocdoni SaaS**

**What happens now:** `/auth/login` and `/auth/refresh` still work, but saas-backend removed `/transactions` and `/transactions/message` in October 2026, so signing fails. `RemoteSigner` is still exported.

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

## Upgrading past 0.10.0

These changes are on `main` and listed under `[Unreleased]` in the repository's `CHANGELOG.md`; they are not on npm yet.

Remove:

- `sik` and `password` from `createAccount`, and `signedSikPayload` and `password` from `createAccountInfo`. See [SIK options](#sik-options).
- Reads of `AccountData.sik`, and `temporarySecretIdentity` from `Election.from`.
- `AnonymousVote`, `client.fetchCircuits()` / `setCircuits()`, `client.anonymousService`, `AnonymousService`, `ZkAPI`, `ChainAPI.circuits()` / `circuit()`, `CensusType.ANONYMOUS`, and handling of the `GET_SIGNATURE` and `CALC_ZK_PROOF` vote steps. See [Anonymous voting classes](#anonymous-voting-classes).
- `VocdoniCensus3Client`, `TokenCensus`, `StrategyCensus`. See [Census3](#census3).
- `WalletAPI`. See [WalletAPI](#walletapi).

Change:

- Give every new account a faucet package, or set `faucet.url`. See [No default faucet](#no-default-faucet).
- Handle `CensusType.UNKNOWN` where code switches on a fetched election's `census.type`: anonymous elections have it.
- Drop a `proof_type` argument to `cspVote` that only repeated the old default. `cspVote` throws if it conflicts with the proof type the CSP dictated, or is not `ECDSA_BLIND` while the signature carries a weight certificate.
- Code that matches the message `The poll vote envelope could not be generated` exactly: the message now ends with `: <reason>`, and the original error is in `cause`.

Nothing to change, but available: the SDK reads `OFF_CHAIN_CA_V3_ECDSA` and `OFF_CHAIN_CA_V3_BLIND` elections as CSP elections and carries their weight certificates from `cspSign` to the vote. See "V3 CSP elections" in `csp.md`.

## CSP salt (blind-csp)

**CSP elections created with `@vocdoni/sdk` 0.10.0 or newer against `vocdoni/blind-csp` older than v0.2.0**

**What happens now:** 0.10.0 and newer publish CSP censuses as `OFF_CHAIN_CA_V2`, which is verified with the V2 salt. `blind-csp` releases before v0.2.0 sign with the legacy salt, so votes fail signature verification.

**Do instead:**

- Upgrade `blind-csp` to v0.2.0 or later. It derives the V2 salt for these elections, but signs weight 1 for every voter, so it serves unweighted votes only.
- For weighted votes, `@vocdoni/sdk` needs a CSP that implements the blind-csp API and signs per-voter weights with the V2 salt. The Vocdoni SaaS CSP signs weights but is reached through [[vocdoni-integrator-sdk]], not this SDK (see `csp.md`).
- Last resort, for a CSP you cannot upgrade: pin `@vocdoni/sdk` 0.9.x, only for non-sensitive, unweighted elections. It creates legacy `OFF_CHAIN_CA` elections, which the chain accepts with a deprecation warning and plans to reject. Their salt is `processID[:20]` (chain ID plus organisation address prefix), shared by every election of the organisation, so a blind signature for one election also verifies on the others, and the salt does not bind the vote weight.
