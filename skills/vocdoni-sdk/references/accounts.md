# `references/accounts.md` — Accounts, faucet, balance

Companion to the [[vocdoni-sdk]] skill. Use this when registering an account on the vochain, fetching account info, funding it with a faucet package, transferring tokens, or generating deterministic wallets for users that don't own one.

## The mental model

Every signer that wants to **create elections** must first register an account on the vochain. Voters don't need an account — they just need to be in the census. The fee for registration and for creating elections is paid in Vocdoni tokens. There is no default faucet: a new account gets its first tokens from a faucet package, which the Vocdoni SaaS backend or the sequencer issues for one address.

## Bootstrap a new account

```ts
await client.createAccount({ faucetPackage: FAUCET_PACKAGE }); // issued for client.wallet's address
```

`createAccount` is idempotent: it fetches the account if it already exists, otherwise it registers it. Registering needs a faucet package: pass `faucetPackage`, or set `faucet: { url }` on the client so it fetches one from a faucet you run (see "Faucet"). With neither, a new account rejects with `A faucet package is required`. An existing account needs no package, so the call is safe on every app start.

Full signature and options:

```ts
client.createAccount(options?: {
  account?: Account;       // metadata; see below
  faucetPackage?: string;  // base64 string; a new account needs it unless the client has faucet.url
}): Promise<AccountData>
```

`@vocdoni/sdk` 0.10.0 and older also take `sik` and `password`. Releases after 0.10.0 do not: remove both when you upgrade (see `removed-features.md`).

Return value:

```ts
type AccountData = {
  account: Account;          // metadata
  address: string;           // 0x-stripped lowercase address
  balance: number;           // in Vocdoni tokens
  nonce: number;             // next-tx nonce
  electionIndex: number;     // how many elections this account has created
  infoURL: string | null;    // IPFS URI of the metadata blob
  transfersCount: number;
  feesCount: number;
};
```

## Account metadata

```ts
import { Account } from '@vocdoni/sdk';

await client.createAccount({
  account: new Account({
    languages: ['en'],
    name: { default: 'Acme Corp', es: 'Acme S.A.' },
    description: 'Our org account on Vocdoni',
    feed: 'https://acme.example/feed.json',
    avatar: 'https://acme.example/avatar.png',
    header: 'https://acme.example/header.png',
    logo:   'https://acme.example/logo.png',
    meta: [
      { key: 'twitter', value: 'https://twitter.com/acme' },
      { key: 'website', value: 'https://acme.example' },
      // value can be any JSON: string, number, array, object
    ],
  }),
  faucetPackage: FAUCET_PACKAGE, // only used when the account does not exist yet
});
```

`Account` accepts:

| Field         | Type                                       | Notes                                                                  |
| ------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| `languages`   | `string[]`                                 | ISO codes for translations supplied in name/description/feed.          |
| `name`        | `string \| MultiLanguage<string>`          | A plain string auto-converts to `{ default: value }`.                  |
| `description` | `string \| MultiLanguage<string>`          | Same string ↔ multi-language behavior.                                 |
| `feed`        | `string \| MultiLanguage<string>`          | URL or per-language URL to a feed (news/activity).                     |
| `header`      | `string`                                   | URL of header image.                                                   |
| `avatar`      | `string`                                   | URL of avatar.                                                         |
| `logo`        | `string`                                   | URL of logo.                                                           |
| `meta`        | `Array<{ key: string; value: any }>`       | Arbitrary key/value pairs. Each `value` may be any JSON.               |

`MultiLanguage<string>` is `{ default: string; [lang: string]: string }`. The `default` entry is mandatory if any per-language entries are provided.

## Update metadata later

```ts
await client.updateAccountInfo(
  new Account({ name: 'New name', logo: 'https://…' })
);
```

`updateAccountInfo` overwrites the metadata. The wallet must already have an account.

## Fetch account info without auto-creating

If you only want to read state and not implicitly create the account, use `fetchAccountInfo` (returns archived accounts as well):

```ts
const info = await client.fetchAccountInfo();                       // own account
const info = await client.fetchAccountInfo('0x123…abc');            // any address
```

Use `fetchAccount(address?)` when you want to **assert** the account exists and is active — it throws on archived accounts.

## Faucet

The client has no default faucet on any env. A faucet package is a signed grant of tokens; the Vocdoni SaaS backend or the sequencer hands one out for one address. Give it to the client in one of two ways:

```ts
// 1. Pass the package you were given for this wallet's address.
await client.createAccount({ faucetPackage: FAUCET_PACKAGE });

// 2. Or point the client at a faucet you run. The client calls
//    GET {url}/open/claim/{address} and reads `faucetPackage` from the JSON answer.
const client = new VocdoniSDKClient({ env: EnvOptions.DEV, wallet, faucet: { url: FAUCET_URL } });
await client.createAccount();
```

With neither, registering a new account rejects with ``A faucet package is required: pass `faucetPackage` (as handed out by the Vocdoni SaaS backend or the sequencer)``. `collectFaucetTokens()` and `fetchFaucetPayload()` follow the same rule.

To top up an account that already exists:

```ts
await client.collectFaucetTokens(FAUCET_PACKAGE); // no argument: fetches from faucet.url, rejects without it
```

If you want the raw payload (e.g. to inspect it):

```ts
const b64 = await client.fetchFaucetPayload();     // fetches from faucet.url; rejects without it
const parsed = client.parseFaucetPackage(b64);     // { payload, signature }
```

`@vocdoni/sdk` 0.10.0 and older fill in `faucet.url` with a Vocdoni faucet host per env. Those hosts no longer resolve, so pass a `faucetPackage` (or your own `faucet.url`) there too.

The SDK's `faucetPackage` is the base64 of a JSON object, not of the protobuf. `parseFaucetPackage` runs `JSON.parse(base64decode(pkg))` and reads two fields:

```json
{ "faucetPayload": "<base64 of the FaucetPayload protobuf bytes>", "signature": "<base64 of the signature bytes>" }
```

Both fields are standard base64 of raw bytes, which is how Go's `encoding/json` writes a `[]byte`. Take `Payload` and `Signature` from `vochain.GenerateFaucetPackage` (vocdoni-node), marshal them as that JSON object (the faucet service in `api/faucet` does the same), then base64 the whole string. Encoding the protobuf directly (base64 of the bytes, with no JSON wrapper) throws `Invalid faucet package`.

## Transfer tokens between accounts

```ts
await client.sendTokens({
  to: '0xRecipientAddress',
  amount: 100,
});
```

The `wallet` option may override which signer pays; otherwise `client.wallet` is used.

## Wallet helpers

### Generate a random wallet bound to the client

```ts
const privateKey = client.generateRandomWallet();
// client.wallet is now a fresh Wallet; save the privateKey if you need persistence
```

### Generate a deterministic wallet from arbitrary data

Useful when voters authenticate via your own login system (no on-chain identity). Same `data` always derives to the same address:

```ts
import { VocdoniSDKClient } from '@vocdoni/sdk';

// sha256('test') = 9f86d081…
const userWallet = VocdoniSDKClient.generateWalletFromData([
  'user1',
  '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
]);

console.log(userWallet.address); // 0x8AF1b3EDB817b5854e3311d583905a3421F49829
```

The `data` argument is concatenated (`Array.prototype.join('')`) before keccak256. **Different orderings give different wallets** — pick an order and stick to it across your codebase.

This wallet can be used for both census membership and voting. Combine it with a per-user login + hashed password for "no-wallet" UX.

## Account lifecycle

- `createAccount` — register (idempotent; a new account needs a faucet package).
- `updateAccountInfo(account)` — change metadata.
- `fetchAccountInfo([address])` / `fetchAccount([address])` — read state.
- `collectFaucetTokens([package])` — collect the tokens of a faucet package.
- `sendTokens({ to, amount, wallet? })` — transfer.

That's the full account API. The next thing you need is a census of voters — see `census.md`.
