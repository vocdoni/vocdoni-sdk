# `references/voting.md` — Casting votes

Companion to the [[vocdoni-sdk]] skill. Use this when submitting a vote, validating eligibility, or constructing one of the `Vote` subclasses.

## The minimal flow

```ts
import { Vote } from '@vocdoni/sdk';

// The client must have a wallet that is the voter (not the creator), and an election ID set.
client.wallet = voterWallet;
client.setElectionId(electionId);

const vote = new Vote([0]); // see "Vote shape" below
const voteId = await client.submitVote(vote);

console.log(`${client.explorerUrl}/verify/#/${voteId}`);
```

`submitVote` returns the vote ID. You can hand it to the voter to look up their receipt.

## Vote shape

The argument to `new Vote([...])` depends on the election shape (see `elections.md` and `election-types.md`). Quick recap:

| Election kind                       | Array length                     | Each entry                                                                  |
| ----------------------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| Base — N questions, single choice each | N (one per question)             | The chosen choice's `value` (set in `addQuestion`; defaults to its index)  |
| Approval                            | number of options                | `0` (reject) or `1` (approve)                                               |
| MultiChoice                         | between `min` and `max`          | choice value, or an abstain marker                                          |
| Budget                              | number of options                | credits allocated to option                                                 |
| Quadratic                           | number of options                | credits allocated to option (cost = value^quadraticCost)                    |
| Ranked                              | number of options                | rank (`0..N-1`), all distinct                                               |

If you're using a variant election, **call `publishedElection.checkVote(vote)`** before submitting — it throws on a bad shape with a helpful message:

```ts
const e = await client.fetchElection(electionId);
try {
  e.checkVote(vote);
} catch (err) {
  // bad ballot shape; show user a clear error before paying for the tx
}
```

## The voter must be in the census

Before voting, sanity-check eligibility:

```ts
const inCensus = await client.isInCensus();    // uses client.wallet + client.electionId
if (!inCensus) {
  // show "you're not eligible"
}
```

`isInCensus()` accepts an options object to override:

```ts
await client.isInCensus({ wallet: someOtherWallet, electionId: someOtherId });
```

## Did they already vote?

```ts
const previousVoteId = await client.hasAlreadyVoted();
// returns the vote ID (string) if they voted, or null otherwise
```

## How many times can they still vote?

If the election allows overwrites (`voteType.maxVoteOverwrites > 0`), each address can resubmit up to that many additional times. To check:

```ts
const remaining = await client.votesLeftCount();
// 0 = used up; > 0 = still can vote/overwrite

const canVote = await client.isAbleToVote(); // sugar: votesLeftCount() > 0
```

## `submitVote` — step-by-step

When you need progress (UI spinners, telemetry), use the async-generator variant:

```ts
for await (const step of client.submitVoteSteps(vote)) {
  switch (step.key) {
    case 'get-election':  /* fetched election metadata */ break;
    case 'get-proof':     /* census proof fetched, or CSP signature attached to the vote */ break;
    case 'generate-tx':   /* tx built */ break;
    case 'sign-tx':       /* tx signed */ break;
    case 'done':          console.log('voteId', step.voteId); break;
  }
}
```

## Vote variants

### `Vote` — standard ballot

```ts
new Vote(votes: Array<number | bigint>, memo?: string);
```

For all non-CSP elections.

### Vote memo (0.10.0)

```ts
const vote = new Vote([0], 'optional note');
vote.memo = 'or set it later';
```

- Max 256 UTF-8 bytes. Longer throws `Memo cannot be longer than 256 bytes`. An empty memo is omitted.
- The chain stores the memo verbatim and serves it in the clear, even on `secretUntilTheEnd` elections. Do not put anything secret in it.
- The SDK's vote-info types don't expose it. Read it from the raw API: `GET ${client.url}/votes/${voteId}`, field `memo` (base64).
- `cspVote` copies the memo of the `Vote` it wraps.

`AnonymousVote` still exists in the SDK, but the chain rejects anonymous elections, see `removed-features.md`.

### `CspVote` — blind-signature ballot

```ts
import { CspProofType, CspVote, Vote } from '@vocdoni/sdk';

const sig = await client.cspSign(voterAddress, token); // { signature, weight }

// Normal path: pass the cspSign result straight to cspVote.
const vote = client.cspVote(new Vote([0]), sig);

// Direct constructor: takes the hex string, not the cspSign object.
const directVote = new CspVote(
  [0],                                  // votes
  sig.signature,                        // required: string
  CspProofType.ECDSA_BLIND_PIDSALTED,   // optional; SDK default
  /* weight? */ sig.weight,             // must match the weight the CSP signed
);
```

The full CSP flow is in `csp.md`.

`submitVote` accepts `Vote` and `CspVote` transparently — it dispatches to the right proof generator based on the election's census type.

## Defaulting to the client's stored state

These all use `client.wallet` and `client.electionId` if not passed explicitly:

```ts
client.isInCensus()
client.hasAlreadyVoted()
client.votesLeftCount()
client.isAbleToVote()
client.submitVote(vote)
client.fetchElection()      // when no id given
```

If you call them without setting `electionId` (and without an `electionId` option), they throw `"No election set"`.

## Pattern: vote with a different wallet on the same client

```ts
const client = new VocdoniSDKClient({ env: EnvOptions.DEV, wallet: creator });
await client.createAccount({ sik: false });
// … create election …
client.setElectionId(electionId);

// Now vote as someone else without spinning up a new client
client.wallet = voterWallet;
await client.submitVote(new Vote([0]));
```

This is the pattern most recipes use to avoid plumbing through multiple clients.

## Pattern: many concurrent voters

Spin up one client per voter (cheap):

```ts
import { Wallet } from '@ethersproject/wallet';
import { EnvOptions, VocdoniSDKClient, Vote } from '@vocdoni/sdk';

await Promise.all(voters.map((voter) => {
  const c = new VocdoniSDKClient({ env: EnvOptions.DEV, wallet: voter, electionId });
  return c.submitVote(new Vote([Math.round(Math.random())]));
}));
```

Each `submitVote` fetches its own proof and signs independently; no shared state needed.

## Common errors

| Error message                                            | Cause                                                                              |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `No wallet set`                                          | `client.wallet` is null; assign it or pass `{ wallet }` in options.                |
| `No election set`                                        | `client.electionId` is null; call `setElectionId(id)` or pass `{ electionId }`.    |
| `Time out waiting for transaction: …`                    | TX wasn't confirmed within `tx_wait`. Bump `attempts` or retry.                    |
| `Account is not in census`                               | The voter's address isn't registered in the published census.                       |
| `Vote already submitted` (or similar)                    | `maxVoteOverwrites` exhausted; check `votesLeftCount` first.                       |
| `Invalid vote`                                           | Vote shape doesn't satisfy `checkVote`; see `election-types.md` for the constraints. |

## Cross-references

- `elections.md` and `election-types.md` — vote shape per election kind.
- `results.md` — read back vote counts, status.
- `csp.md` — the CSP flow for `CspVote`. `removed-features.md` — why `AnonymousVote` no longer works.
