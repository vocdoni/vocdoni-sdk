---
name: vocdoni-ballot-protocol
description: Use this skill whenever the user is reasoning about the *encoding* of Vocdoni ballots and results, the on-chain ballot protocol that vocdoni-sequencer (voconed) enforces under both the legacy @vocdoni/sdk vote types and the integrator SDK's raw `ballotProtocol`. Triggers on questions like "what shape is the vote array", "how are results aggregated", "what does my Vote([2,1,2]) actually mean", "how do I read the result matrix", "what's the difference between maxCount and maxValue", "why does my quadratic vote cost N²", "what is costExponent really", "discrete vs index-weighted aggregation", on `ballotProtocol`, `minValue` or `minTotalCost`, on a vote rejected with `invalid vote: ...`, or any debugging session where a numeric ballot has to be mapped to a tally. Also use when explaining how an election variant (approval, ranked, quadratic, multi-question) works at the bit-level. This skill teaches the data model; vocdoni-integrator-sdk and the legacy vocdoni-sdk teach the client APIs.
---

# Vocdoni Ballot Protocol

A small, deliberate specification for how Vocdoni encodes ballots and accumulates results. It is the on-chain data model that the chain, [[vocdoni-sequencer]] (`voconed`, the single-node Vochain serving DEV/STG/PROD), stores per election and enforces on every ballot. The archived `vocdoni-node` (`go.vocdoni.io/dvote`) is legacy; read the sequencer code, not the node's.

Clients reach it two ways:

- [[vocdoni-integrator-sdk]]: each question carries a raw `ballotProtocol` (`maxCount`, `maxValue`, `maxTotalCost`, `costExponent`, `uniqueValues`, `costFromWeight`, ...) that goes through saas-backend to the chain.
- [[vocdoni-sdk]] (`@vocdoni/sdk`, **legacy**): the `IVoteType` fields and the election variant classes serialise into the same parameters.

Knowing the model lets you debug "why does my vote array produce those results" without guessing, whichever client built the election.

## Core idea

A **voting process** has one or more **fields**. Each field is either:

- a *question* (single-choice-multiquestion elections — `Vote([q1_choice, q2_choice, …])`), or
- an *option* of a single question (approval, multichoice, budget, quadratic, ranked — `Vote([opt1_value, opt2_value, …])`).

A **ballot** is an array of natural numbers, one entry per field. Each entry is the voter's *value* for that field.

**Results** are accumulated in a matrix:

- rows = fields
- columns = possible values for that field (`0`, `1`, …, `maxValue`)
- cell `results[i][j]` = number of voters who put value `j` in field `i`

So results are *not* a per-option vote count — they're a histogram over (field, value) pairs. To get a per-option tally, the client applies an interpretation (index-weighted or discrete-counting; see below).

The exception is `maxValue = 0` (budget, quadratic): each row has a single column, and `results[i][0]` is the sum of the amounts voters gave to field `i`, each multiplied by the voter's census weight unless `costFromWeight` is set (then the weight is the budget and amounts are summed as cast). That is already the per-option total.

## Protocol parameters

These are stored on-chain per election and constrain what ballots are valid. The numeric ones live in the process `voteOptions` (proto `ProcessVoteOptions`, all `uint32`, shown as `tallyMode` by `GET /elections/{id}`); `uniqueValues` and `costFromWeight` live in the `envelopeType`.

| Parameter         | Type     | Meaning                                                                                                                             |
| ----------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `maxCount`        | `uint32` | Number of fields per ballot. Range: `1 ≤ maxCount ≤ 64`, and `maxCount × (maxValue + 1)` must stay within 2^20 result cells.         |
| `maxValue`        | `uint32` | Maximum value any field may take. `0` is a special marker meaning "values are amounts to aggregate" (budget/quadratic).             |
| `minValue`        | `uint32` | Minimum value any field may take. `0` means no minimum; an empty ballot passes. **New with vocdoni-sequencer.**                     |
| `uniqueValues`    | `bool`   | If `true`, no value may appear twice in a single ballot (used by ranked voting).                                                    |
| `maxTotalCost`    | `uint32` | Upper bound on `Σ(value[i] ^ costExponent)`. `0` means "no limit / not applicable".                                                 |
| `minTotalCost`    | `uint32` | Lower bound on the same sum. `0` means no minimum. **New with vocdoni-sequencer.**                                                  |
| `costExponent`    | `uint32` | Plain integer exponent applied per value when computing the total cost (`1` linear, `2` quadratic). Not scaled.                     |
| `costFromWeight`  | `bool`   | If `true`, the voter's census weight replaces `maxTotalCost` as the upper cost bound (`minTotalCost` stays a constant lower bound).  |

`minValue` and `minTotalCost` did not exist before vocdoni-sequencer (spec `docs/specs/2026-10-27-ballot-minimums-design.md`); elections that leave them at `0` are tallied exactly as before.

### Cost formula

```
totalCost = Σ (value[i] ^ costExponent)
```

A ballot is valid only if `minTotalCost ≤ totalCost ≤ maxTotalCost` (each bound ignored when set to `0`; under `costFromWeight` the upper bound is the voter's weight). With `costExponent = 0` every field costs `1`, including a `0` value (`0^0 = 1`), so the total cost is just the number of fields: set `costExponent = 1` when the cost should count the values.

For quadratic voting (`costExponent = 2`):

```
Vote([2, 2, 2, 0])  cost = 2² + 2² + 2² + 0² = 12
Vote([1, 1, 2, 2])  cost = 1² + 1² + 2² + 2² = 10
Vote([0, 3, 1, 1])  cost = 0² + 3² + 1² + 1² = 11
```

### `costExponent` is not scaled

`costExponent` is a plain integer exponent. The chain raises each value to it directly (`new(big.Int).Exp(v, costExponent)` in `vochain/results/results.go`); there is no `× 10 000` scaling and no fractional exponent. `@vocdoni/sdk` sends `1` (its default, and what `BudgetElection` sets) or `2` (`QuadraticElection`'s default `quadraticCost`).

Old SDKs sent an inert default of `10000`. It is harmless while no cost rule applies, which is why the chain does not cap the exponent in general. It caps it only where it matters:

- with `minTotalCost > 0`, a new election with `costExponent > 8` is rejected (`costExponent %d greater than 8`);
- the max-cost check rejects a ballot with any value ≥ 2 through a cheap lower bound before computing a huge power (with `costExponent 10000` and `maxTotalCost 1`, `[1,0,0]` passes and `[2,0,0]` fails).

## Where the rules are enforced

All rules live in one function, `results.CheckVote` (`vochain/results/results.go`), applied in this order: no negative value, `maxCount`, `uniqueValues`, `maxValue`, `minValue`, max cost, `minTotalCost`.

| When                        | What is checked                                                                                                                                                       | On failure                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Election creation           | `maxCount ≥ 1`, result-matrix size, `minValue ≤ maxValue` (when `maxValue > 0`), `minTotalCost ≤ maxTotalCost` (when `maxTotalCost > 0`), `costExponent ≤ 8` when `minTotalCost > 0` | `NewProcessTx` rejects the election (`vochain/transaction/election_tx.go`) |
| Vote submission, plaintext  | Every ballot rule, through `CheckPlaintextBallot` (`vochain/transaction/vote_rules.go`)                                                                                | The vote tx is rejected with `invalid vote: <rule>` (or `cannot decode vote package: ...`) |
| Vote submission, encrypted  | Nothing about the ballot: it cannot be read without the keys                                                                                                          | -                                                                        |
| Tally (and live indexer results) | Every ballot rule, through `AddVote`                                                                                                                             | The ballot is silently skipped; it never reaches the results              |

So an encrypted (`secretUntilTheEnd`) ballot that breaks a rule is accepted and then dropped at the tally. Validate encrypted ballots client-side before sending them.

## Client ↔ protocol mapping

The integrator SDK's `ballotProtocol` (see [[vocdoni-integrator-sdk]]) uses the protocol names directly: `maxCount`, `maxValue`, `maxTotalCost`, `costExponent`, `uniqueValues`, `costFromWeight`, `maxVoteOverwrites`. Its type does not carry `minValue` or `minTotalCost` yet.

These are the corresponding `IVoteType` fields in the legacy `@vocdoni/sdk` (see [[vocdoni-sdk]]'s `elections.md`):

| Protocol            | SDK `IVoteType` field   | Notes                                                                                       |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| `maxCount`          | `maxCount`              | SDK auto-fills as `questions.length` (multi-question) or `choices.length` (single-question). |
| `maxValue`          | `maxValue`              | SDK auto-fills as `max(choices.length - 1)` across questions. Set to `0` for budget/quadratic. |
| `minValue`          | (none)                  | `@vocdoni/sdk` 0.10.0 cannot set it; no variant sends it.                                    |
| `uniqueValues`      | `uniqueChoices`         | Renamed for human clarity. Required by ranked elections.                                     |
| `maxTotalCost`      | `maxTotalCost`          | Election variants set this from `maxBudget` (budget/quadratic).                              |
| `minTotalCost`      | (none)                  | `@vocdoni/sdk` 0.10.0 cannot set it. `BudgetElection`'s `forceFullBudget` is election metadata plus a client-side check in `checkVote`; no minimum reaches the chain. |
| `costExponent`      | `costExponent`          | Sent as is: `1` by default and for budget, `2` for quadratic.                                |
| `costFromWeight`    | `costFromWeight`        | On-chain `envelopeType` flag; the budget/quadratic variants set it with `maxTotalCost = 0` (census weight as budget). |

The SDK's variant classes (`ApprovalElection`, `MultiChoiceElection`, `BudgetElection`, `QuadraticElection`) exist precisely to set the right protocol parameters for common shapes — they're presets, not new on-chain features.

The Go `apiclient` in vocdoni-sequencer can already set `minValue` and `minTotalCost` (`api.VoteType`); the JS clients cannot yet.

## Results matrix — how to read it

`results[fieldIndex][value]` = number of voters who chose `value` for that field (each counted with its census weight in a weighted census). With `maxValue = 0` there is no histogram: see "Amounts" below.

### Worked example: rate 3 candidates 0..2

`maxCount = 3`, `maxValue = 2`, three voters:

```
Vote([2,1,2])  → Lennon=2, Hendrix=1, Joplin=2
Vote([0,1,2])  → Lennon=0, Hendrix=1, Joplin=2
Vote([0,0,0])  → all zeros
```

After accumulation:

```
results = [
  [2, 0, 1],   // field 0 (Lennon):  value 0 chosen by 2 voters, value 1 by 0, value 2 by 1
  [1, 2, 0],   // field 1 (Hendrix): value 0 by 1, value 1 by 2, value 2 by 0
  [1, 0, 2],   // field 2 (Joplin):  value 0 by 1, value 1 by 0, value 2 by 2
]
```

Interpretation (index-weighted): for each field, multiply each count by its column index and sum:

```
Lennon  = 2·0 + 0·1 + 1·2 = 2
Hendrix = 1·0 + 2·1 + 0·2 = 2
Joplin  = 1·0 + 0·1 + 2·2 = 4
Total ballots = (2+0+1) = (1+2+0) = (1+0+2) = 3
```

That's the score per candidate. The on-chain matrix is the raw histogram; the score is computed off-chain by clients.

## Result interpretation modes

For `maxValue > 0` the scrutinizer returns the raw histogram; clients pick one of two aggregations driven by election metadata:

```json
"results": {
  "aggregation": "index-weighted",  // or "discrete-counting"
  "display": "rating"                // "rating" | "simple-question" | "multiple-choice" | "linear-weighted" | "quadratic-voting" | "multiple-question" | "raw"
}
```

### `index-weighted` — single-question-style

For each field, multiply counts by column index, sum. Works for: rating, single choice, multiple choice, linear-weighted ranked. It does not work for budget or quadratic (`maxValue = 0`): their only column has index 0, so every score would be 0. Read them as amounts (below).

```
[[1,0,1], [2,0,0], [0,1,1]]
  → [0·1 + 1·0 + 2·1,   0·2 + 1·0 + 2·0,   0·0 + 1·1 + 2·1]
  → [2, 0, 3]
```

Field 0: 2 points, field 1: 0 points, field 2: 3 points.

### `discrete-counting` — multi-question-style

Field values are just counted (each cell stands on its own; no positional weight). Only valid when each field is a separate question with at most one yes/no per ballot field.

```
[[1,2,0], [0,1,2], [1,1,1]]
  → field 1: choice0 = 1, choice1 = 2, choice2 = 0
     field 2: choice0 = 0, choice1 = 1, choice2 = 2
     field 3: choice0 = 1, choice1 = 1, choice2 = 1
```

Use only with the basic multi-question / single-choice configuration. Quadratic / budget / approval cannot use this mode.

### Amounts — `maxValue = 0` (budget, quadratic)

The chain does not build a histogram: it adds each ballot's value for field `i`, times the voter's census weight (weight 1 when `costFromWeight` is set), into `results[i][0]`, the only column of the row. No aggregation is needed: `results[i][0]` is the total amount given to option `i`.

```
ballots [1,0,3,2] × 10
  → [[10], [0], [30], [20]]
  → option totals 10, 0, 30, 20
```

## Common parameter recipes (with the protocol values)

Each row shows the canonical parameter combination for a familiar election shape, and what the ballot/results look like.

### Rate a product 0..5

Voters give a star rating from `0` to `5`.

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `1`        | `0`        | `5`        | —              | —              | —              | `false`        |

Ballots: `[2]`, `[5]`, `[2]` → results: `[ [0,0,2,0,0,1] ]` (two votes for 2 stars, one for 5).

### Rate N candidates 0..M, ranks may not repeat

Three candidates, scores 0..2 — but each score used at most once (ranking).

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `3`        | `0`        | `2`        | —              | —              | —              | `true`         |

Ballots: permutations such as `[2,0,1]` or `[0,1,2]`. The worked example above uses `uniqueValues = false`; with `true`, `[2,1,2]` and `[0,0,0]` break the rule (rejected at submission when plaintext, skipped at the tally when encrypted).

### Single choice (out of three)

Pick exactly one of three options. The `minTotalCost = 1` half (no blank ballot) is enforced only by vocdoni-sequencer.

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `3`        | `0`        | `1`        | `1`            | `1`            | `1`            | `false`        |

Ballot shape: `[v0, v1, v2]` where each `v_i ∈ {0, 1}` and `Σ v_i = 1`. (i.e. exactly one of the positions is `1`.)

Ballots: `[0,1,0]`, `[0,1,0]`, `[0,0,1]` → results: `[ [3,0,0], [1,2,0], [2,1,0] ]`.

Per-option (index-weighted): `[0·3 + 1·0 + 2·0, 0·1 + 1·2 + 2·0, 0·2 + 1·1 + 2·0] = [0, 2, 1]`.

### Approval voting

"Choose any subset of N options." 5 options, between 0 and N approvals (or with a `min/max` budget on the count itself).

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `5`        | `0`        | `1`        | `3`            | `3`            | `1`            | `false`        |

The `minTotalCost = maxTotalCost = 3` with `costExponent = 1` forces exactly 3 approvals (with `costExponent = 0` every ballot would cost 5). Set both to `0` for unlimited. `minTotalCost` needs vocdoni-sequencer and a client that can send it; without it only the upper bound holds.

Ballots: `[1,1,1,0,0]`, `[0,1,1,1,0]`, `[1,1,1,0,0]` → results: `[ [1,2], [0,3], [0,3], [2,1], [3,0] ]`. Approval count per option: `[2, 3, 3, 1, 0]`.

### Linear weighted (ranked) choice

Sort 5 options; rank `0..4`, each used once.

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `5`        | `0`        | `4`        | —              | —              | —              | `true`         |

The `uniqueValues = true` enforces "no rank used twice".

### Quadratic voting

Distribute 12 credits across 4 NGOs; cost = `value²`.

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `4`        | `0`        | `0` *      | `0`            | `12`           | `2`            | `false`        |

\* `maxValue = 0` here is the "values are aggregable amounts" marker — the upper bound on each individual value comes from `maxTotalCost` and `costExponent`.

Example ballots and their costs:

```
[2,2,2,0]   cost = 4 + 4 + 4 + 0 = 12 ✓
[1,1,2,2]   cost = 1 + 1 + 4 + 4 = 10 ✓
[0,3,1,1]   cost = 0 + 9 + 1 + 1 = 11 ✓
[3,3,0,0]   cost = 9 + 9 + 0 + 0 = 18 ✗ (over 12)
```

The three valid ballots → results: `[ [3], [6], [5], [3] ]`. Each row has one column, the sum of the values given to that option (see "Amounts"); the total per option is `results[i][0]`.

### Multi-question, single choice per question

3 positions (CEO, COO, CFO), 5 candidates per position.

| `maxCount` | `minValue` | `maxValue` | `minTotalCost` | `maxTotalCost` | `costExponent` | `uniqueValues` |
| ---------- | ---------- | ---------- | -------------- | -------------- | -------------- | -------------- |
| `3`        | `0`        | `4`        | —              | —              | —              | `false`        |

Ballots: `[4,3,2]`, `[4,2,3]`, `[0,1,4]` → results `[ [1,0,0,0,2], [0,1,1,1,0], [0,0,1,1,1] ]`.

This is the case to use `discrete-counting`: read each field as "votes per candidate for this position", *not* as "weighted points".

## Why this matters for the client developer

1. **Vote-shape errors stop being mysterious.** `Vote([…])` is exactly the on-chain ballot. When a plaintext vote is rejected with `invalid vote: ...` (for example `max value overflow 3`, `min total cost underflow: 1`, `values are not unique`), the suffix names the broken rule. Look at the protocol params; client-side checks in the SDKs are only partial copies of `CheckVote`.
2. **Results are a histogram, not a tally.** If you `console.log(election.results)` and see a matrix instead of a per-option count, it's not a bug. Pick the right interpretation (`index-weighted`, `discrete-counting`, or plain amounts when `maxValue = 0`) for the election type — see "Result interpretation modes".
3. **Variants are presets, not new primitives.** In the legacy SDK, `ApprovalElection`, `MultiChoiceElection`, `BudgetElection`, `QuadraticElection` set protocol parameters for you. Knowing the underlying parameters helps you (a) understand why the variant is constrained the way it is, and (b) build a custom shape via the base `Election.from(...)` when no variant fits.
4. **`maxValue = 0` is a flag, not zero.** It means "field values are aggregable amounts whose cap comes from `maxTotalCost` and `costExponent`" — used by budget and quadratic. Don't read it as "each value can be at most 0".

## Cross-references

- [[vocdoni-sequencer]] — the chain that stores these parameters and enforces them (`vochain/results/results.go`, `vochain/transaction/vote_rules.go`, `vochain/transaction/election_tx.go`).
- [[vocdoni-integrator-sdk]] — the current client; questions carry the raw `ballotProtocol`, and `@vocdoni/ballot` encodes and decodes it.
- [[vocdoni-sdk]] — the legacy `@vocdoni/sdk`, which produces and consumes ballots of this shape.
  - `references/elections.md` — `IVoteType` fields that map to these protocol parameters.
  - `references/election-types.md` — which preset (Approval/MultiChoice/Budget/Quadratic) sets which parameters.
  - `references/voting.md` — `Vote([…])` shape per election kind.
  - `references/results.md` — reading `election.results` matrices.
- Vocdoni blog post: <https://blog.vocdoni.io/vocdoni-ballot-protocol/>
