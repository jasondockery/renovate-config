# Renovate 45.54.3 structured-log fixture provenance

This sanitized fixture was source-verified on December 31, 2026 against
Renovate tag `45.54.3`, immutable commit
`b90105ff9bbe6b39fd967c6394e0b966883fcc1f`.

The source review checked these logging boundaries at that exact commit:

- [`lib/workers/global/index.ts`](https://github.com/renovatebot/renovate/blob/b90105ff9bbe6b39fd967c6394e0b966883fcc1f/lib/workers/global/index.ts) emits `Renovate started` through `logger.info`.
- [`lib/workers/repository/index.ts`](https://github.com/renovatebot/renovate/blob/b90105ff9bbe6b39fd967c6394e0b966883fcc1f/lib/workers/repository/index.ts) emits `Repository started` through `logger.info`, and `Repository timing splits (milliseconds)` through `logger.debug`. Timing records therefore use level 20, while lifecycle records use level 30.
- [`lib/util/split.ts`](https://github.com/renovatebot/renovate/blob/b90105ff9bbe6b39fd967c6394e0b966883fcc1f/lib/util/split.ts) returns `{ splits, total }` from `getSplits()`.
- [`lib/workers/repository/process/lookup/version-compatibility.ts`](https://github.com/renovatebot/renovate/blob/b90105ff9bbe6b39fd967c6394e0b966883fcc1f/lib/workers/repository/process/lookup/version-compatibility.ts) retains the exact message-less `logger.debug({ update })` call in `restoreVersionCompatibility`, called by the lookup worker. The fixture keeps only the bounded update fields accepted by the parser; wrong levels, missing fields, and extra keys remain rejected.

Between `45.51.4` and `45.54.3`, none of `lib/workers/global/index.ts`,
`lib/workers/repository/index.ts`, `lib/util/split.ts`, or
`lib/workers/repository/process/lookup/version-compatibility.ts` changed. The
lifecycle order is carried forward from the earlier fixture. Numeric values are
deliberately synthetic; warning, error, and fatal records are sanitized hostile
scenarios. Lifecycle, timing, and hostile records explicitly identify the
accepted fixture runtime. The message-less record preserves its exact
source-confirmed shape, with provenance here rather than added log fields.

This fixture establishes source-shape agreement only. It does not establish a
live run, package-update eligibility, or consumer CI success. Fresh field proof
must identify a workflow run using this exact runtime; earlier live runs
belong to previous pins.
