# AGENTS.md

Instructions for coding agents working on `@vocdoni/sdk`, the legacy TypeScript client of the Vochain `/v2` API. The repository has no separate contributor guide; this file holds what an agent must not get wrong.

Using the SDK (not changing it) is documented in the `vocdoni-sdk` skill at `skills/vocdoni-sdk/` (`SKILL.md`, `references/`, `recipes/`).

## Setup and checks

Node.js 18 (`.nvmrc`, and what CI uses) and **Yarn 1**. No lockfile is committed: `yarn.lock` is gitignored. Do not add one, switch package managers or add a `packageManager` field.

Before you say a change is done, run what CI runs:

```bash
yarn lint          # ESLint with Prettier, on src and test (yarn lintfix to fix)
yarn skills:check  # type-checks skills/**/recipes/*.ts against src/
yarn test:unit     # offline unit tests
yarn build         # dist/
```

Every other suite (`test:integration`, `test:service`, `test:api`) needs a local Docker stack and never runs against a deployed server. `yarn test:integration:stack` starts the stack and runs them all; it needs Docker and a `docker login ghcr.io` that can read the private sequencer image. See [test/README.md](test/README.md).

## Layout

```
src/client.ts    VocdoniSDKClient, the facade
src/api/         one module per /v2 API area
src/core/        transactions and vote envelopes
src/services/    account, census, csp, election, faucet, vote…
src/types/       elections, censuses, votes
src/util/        constants (the hosted URLs), helpers
test/unit/       offline tests
test/api/, test/services/, test/integration/   need the Docker stack
test/bundle/     cjs, esm and umd import checks
skills/          vocdoni-sdk/ (usage guide and Claude Code skill)
.claude-plugin/  the vocdoni-sdk plugin manifest
examples/        pinned to old releases (0.7.x); they do not follow main
docs/            TypeDoc build of the API reference
```

## Code rules

- Formatting is Prettier with the settings in `package.json` (120 columns, semicolons, single quotes, `es5` trailing commas), enforced by `yarn lint`.
- In `src/`, hosted URLs live only in `src/util/constants.ts`. Never hard-code one in other code, and never add a default for a service the project does not run (the client has no default faucet).
- A public API or behaviour change updates `skills/vocdoni-sdk/`, `README.md` and `CHANGELOG.md` in the same pull request (see Skills maintenance and Releases).
- Commits are conventional with a lowercase summary: `feat(csp): …`, `fix(faucet): …`, `test: …`, `ci(release): …`.

## Skills maintenance

`skills/vocdoni-sdk/` is both the usage guide and a Claude Code skill. `.claude-plugin/plugin.json` makes this repo the plugin `vocdoni-sdk`, listed in the [vocdoni/skills](https://github.com/vocdoni/skills) marketplace: users install it with `claude plugin install vocdoni-sdk@vocdoni` or `npx @vocdoni/skills install --plugin vocdoni-sdk`, and they get what is on `main`. The ballot and results encoding is explained by the `vocdoni-ballot-protocol` plugin, which lives in vocdoni/skills; `plugin.json` lists it in `dependencies`, so Claude Code installs it too. An npx install does not follow dependencies: those users install it separately.

**Rule: a pull request that adds, changes or removes public API surface or runtime behaviour updates `skills/vocdoni-sdk/` in the same pull request.** That covers exports, options, return shapes, defaults, error messages and removed APIs. Update the `SKILL.md` task table and mental model, the matching `references/*.md` and the recipe that shows the flow. A `**[BREAKING]**` change or a removal also updates `skills/vocdoni-sdk/references/removed-features.md`, the record of what changed since the last published version, whose upgrade list mirrors `## [Unreleased]` in `CHANGELOG.md`. A change to how ballots are encoded or results are aggregated also needs a pull request to the `vocdoni-ballot-protocol` plugin in vocdoni/skills.

- `yarn skills:check` type-checks the recipes only. Code blocks in `SKILL.md` and `references/` are not compiled: check each one you touch against `src/` by hand.
- The skill describes `main`, which can be ahead of npm. State version facts against the last published version ("0.10.0 and older", "after 0.10.0"), never as "the next release".
- `plugin.json` has no `version`, on purpose, so Claude Code tracks this repo's commits and each merge to `main` reaches users. Do not add one: installs would then update only when someone bumps it.
- Keep the plugin `name` as `vocdoni-sdk`, and the skill directory and frontmatter `name` as `vocdoni-sdk`. The marketplace entry and existing `vocdoni-sdk@vocdoni` installs depend on them; renaming needs a matching change in vocdoni/skills.
- The frontmatter `description` (third person, at most 1024 characters) is all the model sees when deciding to load the skill. Update the API names it lists when they change.
- Keep the "Legacy" note in `skills/vocdoni-sdk/SKILL.md`: new integrations use the Integrator SDK, not this one.
- Do not add `commands/`, `agents/`, `hooks/`, `bin/`, `output-styles/`, `workflows/`, `themes/`, `monitors/`, `.mcp.json` or `.lsp.json` at the repo root; Claude Code would load them as part of the plugin (files in `bin/` even land on the Bash PATH).
- A skill-only change needs no CHANGELOG entry: it ships through the marketplace, not npm.

## Releases

`CHANGELOG.md` is written by hand in the [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) format. **Your only part in a release is the changelog line of your pull request.**

Every change users of the package notice adds a line under `## [Unreleased]`, in `### Added`, `### Changed`, `### Fixed` or `### Removed`. Start a breaking change with `**[BREAKING]**` and say what callers must change. Skip it for tests, CI, repository docs and skill-only changes.

Never, unless the maintainer asks for it:

- change `version` in `package.json`;
- rename or remove the `## [Unreleased]` heading;
- add the `release` or `release-dryrun` label to a pull request;
- create `v*` tags or GitHub releases, or run `npm publish`.

The maintainer releases with one pull request (`chore(release): vX.Y.Z`, as in 434b3bf) that renames `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD`, adds the `[X.Y.Z]: https://github.com/vocdoni/vocdoni-sdk/releases/tag/vX.Y.Z` link at the bottom of `CHANGELOG.md` and sets `version` in `package.json`. Merging it with the `release` label runs `.github/workflows/release.yml`: it checks the bundles, tags the merge commit `v<version>`, publishes to npm and creates the GitHub release. The release is created only if `CHANGELOG.md` has exactly one `## [<version>] -` heading. With `release-dryrun` instead, the tag is `v<version>-dryrun`, the release is a draft and nothing is published to npm.
