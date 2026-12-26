# Agent Instructions

Read `AI_THESIS.md` before planning substantial work. `CHARTER.md` defines
ownership, governance, and proof boundaries. `specs/verification.md` defines
proof selection, bindings, and reporting.

## Compass Authority and Skills

Universal engineering invariants live in `.compass/COMPASS.md`, pinned by
`.compass/compass.lock.json` and checked offline by `node .compass/check-compass.mjs`
and `pnpm check:compass`. Load the 8 consolidated Compass skills on demand from
`skills/` (also discoverable via `.agents/skills` and `.claude/skills`):
`verification`, `orchestration`, `independent-code-review`, `repo-delivery`,
`runtime-and-cli`, `product-ux`, `data-and-web`, and `skill-authoring`.

Repo-local skills (kept alongside projected Compass skills):
- `skills/renovate-config-toolchain-authority/SKILL.md` — Node changes only in
  `.node-version`, pnpm only in `package.json#packageManager`; run
  `pnpm toolchain:sync` then `pnpm check:toolchain`.
- `skills/live-renovate-acceptance/SKILL.md` — load before assessing a live
  runner, explaining missing Renovate PRs, reconciling `pnpm outdated`, or
  claiming consumer-level dependency automation proof.

This repository owns dependency-update automation for the owner's repos plus the
public, reusable implementation of one read-only security-hygiene inbox. Keep it
small, observable, and boring: one shared default preset plus opt-in named
presets, one self-hosted runner, one narrow hygiene monitor, and no product code.

## Execution Authority

Complete an approved task through implementation, focused proof, commit, push,
workflow dispatch, and direct repair of failures that task caused. Pause only
before merging or closing a PR; creating a tag or release; changing secrets,
GitHub App permissions, or branch protection; destroying unique work or data; or
materially expanding approved policy or product scope.

Read `git diff --cached --name-only` immediately before committing and confirm
the message covers every staged path. Parallel writers use isolated branches or
worktrees and never push `main`; only an owner-designated integration writer
updates `main` with final exact-SHA proof.

## Operating Rules

- Never commit secrets, tokens, or local machine state. Renovate's GitHub App
  Client ID variable and private-key secret live in this repo's `renovate`
  environment. Security-hygiene credentials, execution, summaries, artifacts,
  and durable issue live only in its private caller repository.
- `tools/github-external-config.json` is the authority for externally supplied
  Actions configuration. `secrets: inherit` and YAML anchors/aliases in
  workflows are forbidden. Managed Renovate consumers never duplicate the
  runner's App credentials.
- Never add `workflow_dispatch` or `schedule` to the public hygiene workflow;
  its first step must fail closed unless the caller repository is private.
- Keep `default.json` limited to policy shared across owner repos; repo-specific
  `packageRules` stay in consuming repos. Preset changes ship as releases so
  consumers pin `#<version>`.
- Keep workflows SHA-pinned with version comments, minimal runner permissions,
  `actions/checkout` with `persist-credentials: false`, and GitHub App scopes
  canonical in `tools/security-policy.mjs`.
- Treat `allowedCommands` as global code-execution authority; changes to runner
  permissions, allowlisted scripts, or `postUpgradeTasks` require owner review.
- `.node-version` is the canonical exact Node pin (`node tools/check-toolchain.mjs`
  rejects drift). Validate Renovate config changes with CI before relying on them.

## Bounded Runs, Proof Honesty, and Verification

- Every job declares `timeout-minutes` and non-stacking `concurrency` where
  scheduled. Use `set -euo pipefail`, capture authoritative exit status across
  pipes, and restrict `|| true` to non-authoritative reporting (`$GITHUB_STEP_SUMMARY`
  and annotations). Every checker needs a negative test and must fail closed.
- State what a green run exercised (deterministic validation, controlled dry run,
  or live scheduled run; warm vs. cold cache) and attribute each fact to the lane
  that proved it. See `CHARTER.md`.
- Inspect the complete diff before expensive proof. Final proof picks one path:
  scoped affected checks OR `pnpm verify` once for cross-cutting changes — never
  both. Order work as index, commit, proof, push.
- Opt-in hooks (`git config core.hooksPath .githooks`) run fast checks only,
  never `pnpm verify`. Hosted `ci-gate` has a 300s wall-clock budget (`tests`
  lane: 30s). See `specs/verification.md`.
