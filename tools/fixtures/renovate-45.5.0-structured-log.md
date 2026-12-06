# Renovate 45.5.0 structured-log fixture provenance

This sanitized fixture was source-verified on December 6, 2026 against
Renovate tag `45.5.0`, immutable commit
`604817412b2b1344ebee14c8000219198da70c08`.

The source review checked these logging boundaries at that exact commit:

- [`lib/workers/global/index.ts`](https://github.com/renovatebot/renovate/blob/604817412b2b1344ebee14c8000219198da70c08/lib/workers/global/index.ts) emits `Renovate started` through `logger.info`.
- [`lib/workers/repository/index.ts`](https://github.com/renovatebot/renovate/blob/604817412b2b1344ebee14c8000219198da70c08/lib/workers/repository/index.ts) emits `Repository started` through `logger.info`, and `Repository timing splits (milliseconds)` through `logger.debug`. Timing records therefore use level 20, while lifecycle records use level 30.
- [`lib/util/split.ts`](https://github.com/renovatebot/renovate/blob/604817412b2b1344ebee14c8000219198da70c08/lib/util/split.ts) returns `{ splits, total }` from `getSplits()`.
- [`lib/workers/repository/process/lookup/version-compatibility.ts`](https://github.com/renovatebot/renovate/blob/604817412b2b1344ebee14c8000219198da70c08/lib/workers/repository/process/lookup/version-compatibility.ts) retains the exact message-less `logger.debug({ update })` call in `restoreVersionCompatibility`, called by the lookup worker. The fixture keeps only the bounded update fields accepted by the parser; wrong levels, missing fields, and extra keys remain rejected.

Three of the four files (`lib/workers/global/index.ts`, `lib/util/split.ts`,
and `lib/workers/repository/process/lookup/version-compatibility.ts`) are
unchanged between `44.173.1` and `45.5.0`; `lib/workers/repository/index.ts`
only refactored `extractResult` assignment from a ternary to an `if`/`else`
with no changes to any logging call site. The lifecycle order is carried
forward from the earlier fixture. Numeric values are deliberately synthetic;
warning, error, and fatal records are sanitized hostile scenarios. Lifecycle,
timing, and hostile records explicitly identify the accepted fixture runtime.
The message-less record preserves its exact source-confirmed shape, with
provenance here rather than added log fields.

This fixture establishes source-shape agreement only. It does not establish a
live run, package-update eligibility, or consumer CI success. Fresh field proof
must identify a workflow run using this exact runtime; earlier live runs
belong to previous pins.
