import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checkCompassProjection,
  checkSkillAdapters,
} from './check-compass-projection.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixtureRoots = new Set()

after(() => {
  for (const root of fixtureRoots) fs.rmSync(root, { recursive: true, force: true })
  fixtureRoots.clear()
})

function fixture() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'renovate-compass-'))
  fixtureRoots.add(root)
  for (const relativePath of ['.agents', '.claude', '.compass', 'skills']) {
    fs.cpSync(path.join(repositoryRoot, relativePath), path.join(root, relativePath), { recursive: true })
  }
  fs.copyFileSync(path.join(repositoryRoot, 'AGENTS.md'), path.join(root, 'AGENTS.md'))
  fs.copyFileSync(path.join(repositoryRoot, 'CLAUDE.md'), path.join(root, 'CLAUDE.md'))
  return root
}

test('Compass projection, discovery adapters, and repo-local skills are valid', async () => {
  assert.deepEqual(await checkCompassProjection(repositoryRoot), [])
})

test('Compass projection rejects projected file drift and unexpected .compass entries', async () => {
  const root = fixture()
  fs.appendFileSync(path.join(root, '.compass/COMPASS.md'), '\n<!-- drift -->\n')
  assert.match((await checkCompassProjection(root)).join('\n'), /digest or byte mismatch: \.compass\/COMPASS\.md/u)

  const extraRoot = fixture()
  fs.writeFileSync(path.join(extraRoot, '.compass/stale.json'), '{}\n')
  assert.match((await checkCompassProjection(extraRoot)).join('\n'), /unexpected file in \.compass\/: \.compass\/stale\.json/u)
})

test('Compass projection rejects stale or symlinked skill discovery adapters', async () => {
  const root = fixture()
  const lock = JSON.parse(fs.readFileSync(path.join(root, '.compass/compass.lock.json'), 'utf8'))
  assert.deepEqual(checkSkillAdapters(root, lock), [])

  fs.mkdirSync(path.join(root, '.agents/skills/stale-skill'), { recursive: true })
  fs.writeFileSync(path.join(root, '.agents/skills/stale-skill/SKILL.md'), 'stale\n')
  assert.match(checkSkillAdapters(root, lock).join('\n'), /unexpected, missing, or stale adapter entry/u)

  const symlinkRoot = fixture()
  const target = path.join(symlinkRoot, '.claude/skills/verification/SKILL.md')
  fs.rmSync(target)
  fs.symlinkSync('../../../skills/verification/SKILL.md', target)
  assert.match((await checkCompassProjection(symlinkRoot)).join('\n'), /symlink not permitted|regular SKILL\.md adapter/u)
})

test('Compass projection rejects oversized AGENTS.md, bloated CLAUDE.md, missing routes, or missing local skills', async () => {
  const root = fixture()
  fs.writeFileSync(path.join(root, 'AGENTS.md'), `${'line\n'.repeat(101)}`)
  assert.match((await checkCompassProjection(root)).join('\n'), /AGENTS\.md exceeds 100 lines/u)

  const routeRoot = fixture()
  fs.writeFileSync(path.join(routeRoot, 'AGENTS.md'), '# Local only\n')
  assert.match((await checkCompassProjection(routeRoot)).join('\n'), /AGENTS\.md does not route to required authority or skill: \.compass\/COMPASS\.md/u)

  const claudeRoot = fixture()
  fs.writeFileSync(path.join(claudeRoot, 'CLAUDE.md'), '# Claude\n\nline 1\nline 2\n@AGENTS.md\n')
  assert.match((await checkCompassProjection(claudeRoot)).join('\n'), /CLAUDE\.md must be a <= 3-line @AGENTS\.md adapter/u)

  const localSkillRoot = fixture()
  fs.rmSync(path.join(localSkillRoot, 'skills/live-renovate-acceptance/SKILL.md'))
  assert.match((await checkCompassProjection(localSkillRoot)).join('\n'), /repo-local skill is missing: skills\/live-renovate-acceptance\/SKILL\.md/u)
})
