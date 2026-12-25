import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  formatGitHubOutputs,
  parseHygieneState,
} from './security-hygiene-state.mjs'

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'security-hygiene-state.mjs'
)

function runFixture(contents, { missing = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hygiene-state-'))
  const statePath = path.join(directory, 'state.json')
  if (!missing) fs.writeFileSync(statePath, contents)
  const result = spawnSync(process.execPath, [SCRIPT, statePath], {
    encoding: 'utf8',
  })
  fs.rmSync(directory, { recursive: true, force: true })
  return result
}

test('valid false monitor state emits exact GitHub outputs', () => {
  const state = parseHygieneState('{"monitorBroken":false,"overdueCount":0}')
  assert.deepEqual(state, { monitorBroken: false, overdueCount: 0 })
  assert.equal(formatGitHubOutputs(state), 'monitor_broken=false\noverdue_count=0')
  const result = runFixture('{"monitorBroken":false,"overdueCount":0}')
  assert.equal(result.status, 0)
  assert.equal(result.stdout, 'monitor_broken=false\noverdue_count=0\n')
})

test('parseHygieneState rejects malformed state payloads', () => {
  for (const [name, contents, message] of [
    ['invalid JSON', '{', /valid JSON/],
    ['missing property', '{"monitorBroken":false}', /overdueCount/],
    ['string Boolean', '{"monitorBroken":"false","overdueCount":0}', /Boolean/],
    ['negative count', '{"monitorBroken":false,"overdueCount":-1}', /non-negative/],
    ['fractional count', '{"monitorBroken":false,"overdueCount":1.5}', /integer/],
  ]) {
    assert.throws(() => parseHygieneState(contents), message, name)
  }
})

test('missing state file fails closed', () => {
  const result = runFixture('', { missing: true })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /ENOENT/)
  assert.equal(result.stdout, '')
})
