import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  assertGithubActionsPolicy,
  assertReviewedPolicy,
  namedPresetValidatorArguments,
  policyValidatorArguments,
} from './check-renovate-effective-policy.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const accepted = JSON.parse(fs.readFileSync(path.join(root, 'default.json'), 'utf8'))
const reviewed = JSON.parse(fs.readFileSync(
  path.join(root, 'tools/fixtures/preset/default-five-day-policy.json'),
  'utf8'
))

test('accepts only the exact owner-reviewed active policy', () => {
  assert.doesNotThrow(() => assertReviewedPolicy(accepted, reviewed))

  for (const mutate of [
    (value) => { value.extends.push('group:allNonMajor') },
    (value) => { value.prHourlyLimit = 99 },
    (value) => { value.packageRules.push({ matchManagers: ['npm'], enabled: false }) },
    (value) => { value.vulnerabilityAlerts.automerge = true },
  ]) {
    const changed = structuredClone(reviewed)
    mutate(changed)
    assert.throws(() => assertReviewedPolicy(accepted, changed), /exact owner-reviewed/)
  }
})

// The degradations the required integration lane exists to catch. Each is a
// realistic way the effective five-day floor, security timing, or human merge
// boundary could drift, and each must stop the lane at its first gate rather
// than reach a green receipt. `checkEffectivePolicy` calls this before it
// resolves anything against the runtime, so these are provable offline.
test('rejects weakened age/filter policy or expanded security merge authority', () => {
  const degradations = {
    'later npm rule below five days': (value) => {
      value.packageRules.find((rule) => JSON.stringify(rule.matchDatasources) === JSON.stringify(['npm']))
        .minimumReleaseAge = '3 days'
    },
    'top-level age below five days': (value) => { value.minimumReleaseAge = '3 days' },
    'npm rule no longer failing closed': (value) => {
      value.packageRules.find((rule) => JSON.stringify(rule.matchDatasources) === JSON.stringify(['npm']))
        .internalChecksFilter = 'none'
    },
    'python line-bump rule losing dashboard approval': (value) => {
      value.packageRules.find((rule) => JSON.stringify(rule.matchPackageNames) === JSON.stringify(['python/cpython']))
        .dependencyDashboardApproval = false
    },
    'python line-bump rule gaining automerge': (value) => {
      value.packageRules.find((rule) => JSON.stringify(rule.matchPackageNames) === JSON.stringify(['python/cpython']))
        .automerge = true
    },
    'top-level internal checks relaxed': (value) => { value.internalChecksFilter = 'none' },
    'security updates inheriting an age floor': (value) => {
      value.vulnerabilityAlerts.minimumReleaseAge = '5 days'
    },
    'security updates losing their schedule bypass': (value) => {
      value.vulnerabilityAlerts.schedule = ['before 4am on monday']
    },
    'security updates losing their rate-limit bypass': (value) => {
      value.vulnerabilityAlerts.prConcurrentLimit = 5
    },
    'security updates gaining Renovate merge authority': (value) => {
      value.vulnerabilityAlerts.automerge = true
    },
    'security updates gaining platform merge authority': (value) => {
      value.vulnerabilityAlerts.platformAutomerge = true
    },
    'routine updates regaining a weekly calendar gate': (value) => {
      value.extends.push('schedule:weekly')
    },
    'an added later rule disabling npm updates': (value) => {
      value.packageRules.push({ matchDatasources: ['npm'], minimumReleaseAge: '0 days' })
    },
  }

  for (const [label, mutate] of Object.entries(degradations)) {
    const weakened = structuredClone(accepted)
    mutate(weakened)
    assert.notDeepEqual(weakened, reviewed, `${label} must actually change the policy`)
    assert.throws(
      () => assertReviewedPolicy(weakened, reviewed),
      /exact owner-reviewed/,
      `the integration lane must reject: ${label}`
    )
  }
})

test('pins strict no-global validation to the active preset', () => {
  assert.deepEqual(policyValidatorArguments, [
    '--strict',
    '--no-global',
    'default.json',
  ])
})

test('pins strict no-global validation to the opt-in groundwork-core preset', () => {
  assert.deepEqual(namedPresetValidatorArguments, [
    '--strict',
    '--no-global',
    'groundwork-core.json',
  ])
})

test('groundwork-core named preset enables the core submodule rule without restating the age floor', () => {
  const named = JSON.parse(fs.readFileSync(path.join(root, 'groundwork-core.json'), 'utf8'))
  assert.equal(Object.hasOwn(named, 'minimumReleaseAge'), false)
  assert.equal(Object.hasOwn(named, 'internalChecksFilter'), false)
  assert.equal(named['git-submodules']?.enabled, true)
  const rule = named.packageRules.find((entry) =>
    JSON.stringify(entry.matchManagers) === JSON.stringify(['git-submodules']) &&
    JSON.stringify(entry.matchDepNames) === JSON.stringify(['core'])
  )
  assert.equal(rule.overrideDatasource, 'github-tags')
  assert.equal(rule.overridePackageName, 'jasondockery/groundwork-core')
  assert.equal(rule.versioning, 'semver')
  assert.equal(rule.groupName, 'groundwork-core')
  assert.equal(rule.commitMessageTopic, 'groundwork-core')
  assert.equal(rule.automerge, false)
})

const FIXED_NOW = Date.parse('2026-06-01T12:00:00.000Z')
const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000

function stubGithubActionsRuntime(overrides = {}) {
  return {
    resolved: {
      pinDigests: true,
      minimumReleaseAge: '5 days',
      internalChecksFilter: 'strict',
    },
    now: () => FIXED_NOW,
    getVersioning: (name) => {
      assert.equal(name, 'github-actions')
      return { name }
    },
    applyPackageRules: async (dep) => ({ ...dep }),
    filterInternalChecks: async (_config, _versioning, _updateType, releases) => ({
      pendingChecks: FIXED_NOW - Date.parse(releases[0].releaseTimestamp) < FIVE_DAYS_MS,
    }),
    applyMinimumReleaseAgeToDigestUpdate: async (update, config, _res, _resolved, timestamp) => {
      if (config.internalChecksFilter === 'strict' && FIXED_NOW - Date.parse(timestamp) < FIVE_DAYS_MS) {
        update.pendingChecks = true
      }
    },
    ...overrides,
  }
}

test('assertGithubActionsPolicy accepts compliant SHA-pinned action and workflow policy', async () => {
  await assert.doesNotReject(() => assertGithubActionsPolicy(stubGithubActionsRuntime()))
})

test('assertGithubActionsPolicy rejects weakened pinDigests, age floor, filter, or digest boundary behavior', async () => {
  const cases = [
    [
      'workflow depType losing pinDigests',
      {
        applyPackageRules: async (dep) => ({
          ...dep,
          pinDigests: dep.depType === 'workflow' ? false : true,
        }),
      },
      /pin digests/,
    ],
    [
      'action depType lowering minimumReleaseAge',
      {
        applyPackageRules: async (dep) => ({
          ...dep,
          minimumReleaseAge: dep.updateType === 'patch' ? '3 days' : '5 days',
        }),
      },
      /five-day floor/,
    ],
    [
      'relaxing internalChecksFilter',
      {
        applyPackageRules: async (dep) => ({
          ...dep,
          internalChecksFilter: 'none',
        }),
      },
      /fail closed/,
    ],
    [
      'versioned update not pending under five days',
      {
        filterInternalChecks: async () => ({ pendingChecks: false }),
      },
      /one minute under five days must remain pending/,
    ],
    [
      'versioned update still pending over five days',
      {
        filterInternalChecks: async () => ({ pendingChecks: true }),
      },
      /one minute over five days must advance/,
    ],
    [
      'pinDigest update not pending under five days',
      {
        applyMinimumReleaseAgeToDigestUpdate: async (update, _config, _res, _resolved, timestamp) => {
          if (update.updateType === 'digest' && FIXED_NOW - Date.parse(timestamp) < FIVE_DAYS_MS) {
            update.pendingChecks = true
          }
        },
      },
      /pinDigest update one minute under five days must remain pending/,
    ],
    [
      'digest update still pending over five days',
      {
        applyMinimumReleaseAgeToDigestUpdate: async (update) => {
          update.pendingChecks = true
        },
      },
      /digest update one minute over five days must advance/,
    ],
  ]

  for (const [label, overrides, pattern] of cases) {
    await assert.rejects(
      () => assertGithubActionsPolicy(stubGithubActionsRuntime(overrides)),
      pattern,
      `must reject: ${label}`
    )
  }
})
