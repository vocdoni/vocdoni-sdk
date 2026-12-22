# vocdoni-node routes voconed does not serve

Source: `api/removed.go` in `vocdoni/vocdoni-sequencer`. Paths are relative to the API prefix
(`/v2` by default). Every route below still answers, with HTTP 410 and API error code 4067:

```json
{"error":"endpoint removed: GET /chain/info/circuit: anonymous voting is not supported","code":4067}
```

The message is `endpoint removed: <METHOD> <path>: <reason>`. Most reasons name the replacement:
a `/page/{page}` path became a `?page=` query parameter, and a `/count` route became a field of
another response or `pagination.totalItems`.

## Paginated lists and counters (replacement exists)

| Removed | Use instead |
| --- | --- |
| `GET /accounts/count` | `GET /accounts`, field `pagination.totalItems` |
| `GET /accounts/page/{page}` | `GET /accounts?page={page}` |
| `GET /accounts/{accountId}/fees/page/{page}` | `GET /chain/fees?accountId={accountId}&page={page}` |
| `GET /accounts/{accountId}/transfers/count` | `transfersCount` from `GET /accounts/{accountId}` |
| `GET /accounts/{accountId}/transfers/page/{page}` | `GET /chain/transfers?accountId={accountId}&page={page}` |
| `GET /accounts/{organizationId}/elections/count` | `GET /elections?organizationId={organizationId}`, field `pagination.totalItems` |
| `GET /accounts/{organizationId}/elections/page/{page}` | `GET /elections?organizationId={organizationId}&page={page}` |
| `GET /accounts/{organizationId}/elections/status/{status}/page/{page}` | `GET /elections?organizationId={organizationId}&status={status}&page={page}` |
| `GET /chain/blocks/{height}/transactions/page/{page}` | `GET /chain/transactions?height={height}&page={page}` |
| `GET /chain/fees/page/{page}` | `GET /chain/fees?page={page}` |
| `GET /chain/fees/reference/{reference}/page/{page}` | `GET /chain/fees?reference={reference}&page={page}` |
| `GET /chain/fees/type/{type}/page/{page}` | `GET /chain/fees?type={type}&page={page}` |
| `GET /chain/organizations/count` | `organizationCount` from `GET /chain/info` |
| `POST /chain/organizations/filter/page/{page}` | `GET /chain/organizations?organizationId={id}&page={page}` |
| `GET /chain/organizations/page/{page}` | `GET /chain/organizations?page={page}` |
| `GET /chain/transactions/count` | `transactionCount` from `GET /chain/info` |
| `GET /chain/transactions/page/{page}` | `GET /chain/transactions?page={page}` |
| `GET /chain/transactions/{height}/{index}` | `GET /chain/transactions?height={height}` (items carry `index` and `hash`), then `GET /chain/transactions/{hash}` |
| `POST /elections/filter` | `GET /elections` with query parameters |
| `POST /elections/filter/page/{page}` | `GET /elections` with query parameters and `page={page}` |
| `GET /elections/page/{page}` | `GET /elections?page={page}` |
| `GET /elections/{electionId}/votes/count` | `voteCount` from `GET /elections/{electionId}` |
| `GET /elections/{electionId}/votes/page/{page}` | `GET /votes?electionId={electionId}&page={page}` |

## Features that are gone (no replacement)

| Removed | Reason in the 410 message |
| --- | --- |
| `GET /chain/info/circuit` | anonymous voting is not supported |
| `GET /siks/{address}` | anonymous voting is not supported |
| `GET /siks/proof/{address}` | anonymous voting is not supported |
| `GET /siks/roots` | anonymous voting is not supported |
| `GET /censuses/export/ipfs` | this node does not use IPFS, use `GET /censuses/export` and `POST /censuses/import` |
| `GET /censuses/export/ipfs/list` | same as above |
| `GET /censuses/import/{ipfscid}` | same as above |
| `GET /chain/export/indexer` | exporting the indexer is not available |
| `GET /open/claim/{to}` | this node has no faucet: a funded account signs the faucet package (`vochain.GenerateFaucetPackage`) |
| `GET /wallet/bootstrap` | the wallet API is not available |
| `POST /wallet/election` | the wallet API is not available |
| `GET /wallet/transfer/{dstAddress}/{amount}` | the wallet API is not available |

`GET /censuses/export` and `POST /censuses/import` are admin routes (`--adminToken`), not public
ones (`api/censuses.go`).
