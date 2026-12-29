import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const toolsDirectory = path.dirname(fileURLToPath(import.meta.url))
const repositoryRoot = path.resolve(toolsDirectory, '..')

test('tool test suites leave zero temporary entries behind in TMPDIR', (context) => {
  const isolatedTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'renovate-tmp-cleanup-'))
  context.after(() => fs.rmSync(isolatedTmp, { recursive: true, force: true }))

  const testFiles = [
    'tools/check-compass-projection.test.mjs',
    'tools/check-toolchain.test.mjs',
    'tools/github-external-config.test.mjs',
    'tools/pnpm-readonly.test.mjs',
    'tools/renovate-config-receipt.test.mjs',
    'tools/renovate-run-receipt.test.mjs',
    'tools/security-hygiene-state.test.mjs',
    'tools/validate-renovate.test.mjs',
  ]

  const childEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('NODE_TEST_'))
  )

  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...testFiles], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    env: {
      ...childEnv,
      TMPDIR: isolatedTmp,
      TEMP: isolatedTmp,
      TMP: isolatedTmp,
    },
  })

  assert.equal(
    result.status,
    0,
    `expected guarded test suites to pass:\n${result.stdout}\n${result.stderr}`
  )
  assert.doesNotMatch(
    result.stderr,
    /skipping running files/i,
    `expected child node --test not to skip files:\n${result.stderr}`
  )
  const passMatch = /^# pass (\d+)$/m.exec(result.stdout)
  assert.ok(
    passMatch && Number(passMatch[1]) >= 10,
    `expected at least 10 passing tests in child run:\n${result.stdout}\n${result.stderr}`
  )
  assert.deepEqual(fs.readdirSync(isolatedTmp), [])
})
