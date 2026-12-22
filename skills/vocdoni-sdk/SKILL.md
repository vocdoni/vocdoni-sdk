---
name: vocdoni-sdk
description: 'Legacy. Use this skill when maintaining existing code that uses the legacy Vocdoni SDK (`@vocdoni/sdk`), the TypeScript client of the Vochain `/v2` API, now served by vocdoni-sequencer. Triggers on imports from `@vocdoni/sdk`, VocdoniSDKClient, EnvOptions.DEV/STG/PROD, Vochain accounts and faucet packages, census classes (PlainCensus/WeightedCensus/CspCensus), election variants (approval / ranked / multichoice / budget / quadratic), CSP voting (cspStep, cspSign, CspVote, weighted CSP votes, weight certificates, V3 CSP census origins), vote memos, reading results, and upgrading to or past @vocdoni/sdk 0.10.0. Also use when old code calls something removed from the SDK (AnonymousVote, SIKs, VocdoniCensus3Client, TokenCensus, WalletAPI, the default faucet) or uses RemoteSigner against the SaaS, and needs a replacement. New integrations do not use this SDK: they build on the Vocdoni Integrator SDK (`@vocdoni/api-client`, `@vocdoni/api-voting`) against the SaaS API, covered by the vocdoni-integrator-sdk skill.'
---

# Vocdoni SDK

> **Legacy.** Use this skill to maintain existing `@vocdoni/sdk` code; do not start new work on it.
> New integrations build on [[vocdoni-integrator-sdk]], which talks to the Vocdoni SaaS API
> (saas-backend) rather than to the chain. The chain this SDK talks to is now served by
> [[vocdoni-sequencer]], which replaced the archived vocdoni-node. It keeps the `/v2` API, with
> these breaks:
>
> - **`@vocdoni/sdk` 0.8.3 and older break on paginated and count calls.** They call
>   `/accounts/page/`, `/accounts/count`, `/elections/page/{page}`, `/elections/{id}/votes/count`,
>   `/chain/transactions/page/` and similar, which now answer 410 (code 4067). 0.9.0 and newer use
>   `?page=` queries: upgrade. The full list is in
>   `references/removed-routes.md`.
> - **Anonymous (ZK) voting** is gone: the chain rejects it and the SIK and circuit routes return 410.
>   After 0.10.0 the SDK has no anonymous or SIK API, and creating or voting on an anonymous election
>   throws before anything is sent.
> - **Census3** is shut down. `VocdoniCensus3Client`, `TokenCensus` and `StrategyCensus` fail on 0.10.0
>   and older, and are not exported after 0.10.0.
> - **RemoteSigner** against the SaaS can log in but cannot sign: its `/transactions` routes are gone.
> - **CSP elections need the V2 salt.** 0.10.0 and newer publish them as `OFF_CHAIN_CA_V2`, so the CSP must be `vocdoni/blind-csp` v0.2.0 or later (see `references/removed-features.md`).
> - **There is no default faucet.** A new account needs a faucet package:
>   `createAccount({ faucetPackage })`, or `faucet: { url }` on the client for a faucet you run
>   (see `references/accounts.md`).
>
> What breaks and what to use instead: `references/removed-features.md`.
> This skill tracks the `main` branch of [vocdoni/vocdoni-sdk](https://github.com/vocdoni/vocdoni-sdk).
> The `[Unreleased]` section of its `CHANGELOG.md` is not on npm yet, so where releases differ the
> references say "0.10.0 and older" or "after 0.10.0".

The `@vocdoni/sdk` TypeScript/JavaScript library is the official client for the [Vocdoni voting protocol](https://vocdoni.io/developers). It lets an application:

- Bootstrap a signing account on the Vocdoni chain (vochain).
- Build a census of eligible voters (plain list, weighted, or CSP-gated).
- Create a voting process ("election") with a wide range of variants and configurations.
- Cast votes and read results.

This skill is the entry point. Read the section that matches the task; load the reference file from `references/` for the full API; lift a recipe from `recipes/` when you need a complete working flow.

## How to use this skill

1. **Identify which area of the SDK the task touches.** The "Common task → reference" table below maps user intents to files.
2. **Read only the references you need.** Each reference is a self-contained map of one area's classes, types, and methods, with terse rationale and short examples. Most tasks need 1–3 references.
3. **Start from a recipe when the task fits one.** The `recipes/` directory has complete, runnable TypeScript files for the canonical flows. Copy the relevant one, then adapt — don't reinvent the boilerplate. The recipes read the creator's key and funding from the environment: `CREATOR_PRIVATE_KEY` (a random wallet when unset, which only `FAUCET_URL` can fund), `FAUCET_PACKAGE` (a faucet package issued for the creator's address) and `FAUCET_URL` (optional; a faucet you run).
4. **Stay within the documented API.** The SDK has many subtle shape requirements (which census type goes with which election type, which fields are required for which variant, default values). The reference files spell these out. Guessing leads to runtime errors.

## Common task → reference

| User wants to…                                          | Read first                                                   | Recipe                            |
| ------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------- |
| Set up the client / pick environment                    | `references/client.md`                                       | —                                 |
| Create or fund an account                               | `references/accounts.md`                                     | —                                 |
| Build a list-of-addresses census                        | `references/census.md`                                       | `recipes/basic-poll.ts`           |
| Build a per-voter weighted census                       | `references/census.md`                                       | `recipes/weighted-census.ts`      |
| Create a vanilla yes/no or multi-question poll          | `references/elections.md` + `references/voting.md`           | `recipes/basic-poll.ts`           |
| Approval voting (pick N of M)                           | `references/election-types.md` + `references/voting.md`      | `recipes/approval-vote.ts`        |
| Quadratic voting                                        | `references/election-types.md` + `references/voting.md`      | `recipes/quadratic-vote.ts`       |
| Ranked / linear-weighted-choice voting                  | `references/election-types.md` + `references/voting.md`      | `recipes/ranked-vote.ts`          |
| Multi-choice voting (min/max, can-abstain)              | `references/election-types.md` + `references/voting.md`      | `recipes/multichoice-vote.ts`     |
| Budget-based voting (allocate credits)                  | `references/election-types.md` + `references/voting.md`      | —                                 |
| CSP-gated voting (blind-signature census)               | `references/csp.md` + `references/census.md`                 | `recipes/csp-vote.ts`             |
| Weighted CSP vote / vote memo (SDK 0.10.0)              | `references/csp.md` + `references/voting.md`                 | `recipes/csp-vote.ts`             |
| Vote on a V3 CSP election / weight certificates (after 0.10.0) | `references/csp.md`                                   | —                                 |
| Code uses anonymous voting, SIKs, Census3, WalletAPI or RemoteSigner | `references/removed-features.md`                | —                                 |
| Account creation fails with `A faucet package is required` | `references/accounts.md`                                  | —                                 |
| Upgrade an old SDK                                      | `references/removed-features.md`                             | —                                 |
| Read election results / status                          | `references/results.md`                                      | —                                 |
| Pause / cancel / end / continue an election             | `references/elections.md`                                    | —                                 |
| Debug a runtime error                                   | `references/errors.md`                                       | —                                 |
| Understand the on-chain ballot/results encoding         | [[vocdoni-ballot-protocol]] skill (its own plugin)           | —                                 |

## The SDK in one minute

```ts
import { Wallet } from '@ethersproject/wallet';
import {
  Election,
  EnvOptions,
  PlainCensus,
  VocdoniSDKClient,
  Vote,
} from '@vocdoni/sdk';

// 1. Client. EnvOptions.DEV is the testing environment; PROD is mainnet.
// The creator's key is a fixed one, not a random wallet: a faucet package is issued for its address.
const creator = new Wallet(process.env.CREATOR_PRIVATE_KEY!);
const client = new VocdoniSDKClient({ env: EnvOptions.DEV, wallet: creator });

// 2. Bootstrap the creator's account on the Vocdoni chain. A new account needs a faucet package
//    issued for the creator's address: there is no default faucet. An existing account needs none.
await client.createAccount({ faucetPackage: process.env.FAUCET_PACKAGE });

// 3. Build a census of eligible voters.
const census = new PlainCensus();
const voter = Wallet.createRandom();
census.add(await voter.getAddress());

// 4. Define and create the election. The end date is required.
const election = Election.from({
  title: 'Is the sky blue?',
  description: 'A very important question',
  endDate: new Date(Date.now() + 60 * 60 * 1000), // 1 hour from now
  census,
});
election.addQuestion('Pick one', '', [
  { title: 'Yes', value: 0 },
  { title: 'No',  value: 1 },
]);
const electionId = await client.createElection(election);
client.setElectionId(electionId);

// 5. Vote (as the voter, not the creator). Wait ~28s for the election to be ready on-chain.
await new Promise((r) => setTimeout(r, 28_000));
client.wallet = voter;
await client.submitVote(new Vote([0])); // votes "Yes"

// 6. Read results.
const result = await client.fetchElection();
console.log(result.results); // [[ "1", "0" ]]  → 1 vote for choice 0 ("Yes")
```

This is the spine of every Vocdoni flow. Every variant (CSP, weighted, quadratic, ranked) is the same shape with a different census, a different election variant class, and/or different `voteType` parameters.

## Mental model

- **The Vochain is Vocdoni's own chain, now a single node (vocdoni-sequencer / voconed) behind the SaaS; `/v2` is its API.** Account creation, election creation, and votes are all signed transactions against it.
- **Three environments:** `EnvOptions.DEV` (testing; it may be reset), `EnvOptions.STG` (stable API) and `EnvOptions.PROD` (real elections). The same code works on all three; only the constant changes. None has a default faucet: on every one a new account needs a faucet package, issued for its address by the Vocdoni SaaS backend or the sequencer (`references/accounts.md`).
- **The signer matters who you're acting as.** Creating an election uses the creator's wallet; submitting a vote uses the voter's wallet. The client's `wallet` is mutable (`client.wallet = voter`) and a new client can be cheaply instantiated per actor.
- **`client.setElectionId(id)` is sticky.** Many methods (`submitVote`, `isInCensus`, `hasAlreadyVoted`, `fetchElection`) default to this stored ID. Forgetting to set it is a frequent bug.
- **Election creation is asynchronous on-chain.** After `createElection()` returns, wait until `client.fetchElection(id).then(e => e.status)` reaches `ElectionStatus.ONGOING` before voting. Block time is ~10–13s; recipes show the polling pattern.
- **Census types are bound to election types.** CSP elections need a `CspCensus`; weighted/quadratic typically want a `WeightedCensus`. `references/census.md` and `references/election-types.md` cross-link these constraints.

## Trustworthy reading order when the task is open-ended

If the user hasn't pinned the shape of the task, this is the safest order to load context:

1. `references/client.md` — confirms env, signer, and which constants you'll need.
2. `references/elections.md` — the core `Election.from()` shape, `IElectionType`, `IVoteType`, lifecycle.
3. `references/census.md` — pick the right census class for the election.
4. `references/voting.md` — submit-vote shape, the `Vote` constructor, the check methods (`isInCensus`, `hasAlreadyVoted`).
5. Then a `recipes/*.ts` file for the closest scenario.

CSP and election-type variants are specializations of this baseline — go to their reference when you know that's the shape.

## The ballot protocol skill

For protocol-level questions ("what shape is the vote array", "what does my result matrix mean", "what is `costExponent` *really*", "discrete vs index-weighted aggregation"), load the [[vocdoni-ballot-protocol]] skill, from the `vocdoni-ballot-protocol` plugin of the [vocdoni/skills](https://github.com/vocdoni/skills) marketplace. It encodes the on-chain data model the SDK serialises into — useful for debugging vote-shape errors and understanding why a given election variant constrains things the way it does.

Claude Code installs that plugin together with this one. An npx install does not, so if the skill is missing, tell the user to run `npx @vocdoni/skills install --plugin vocdoni-ballot-protocol`.
