#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { inspectCompassProjection } from '../.compass/check-compass.mjs'
import { isMainModule } from './is-main.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ADAPTER_ROOTS = Object.freeze(['.agents/skills', '.claude/skills'])
const REPO_LOCAL_SKILLS = Object.freeze([
  'skills/live-renovate-acceptance/SKILL.md',
  'skills/renovate-config-toolchain-authority/SKILL.md',
])
const REQUIRED_AGENTS_ROUTES = Object.freeze([
  '.compass/COMPASS.md',
  ...REPO_LOCAL_SKILLS,
])

export function checkSkillAdapters(root, lock) {
  const problems = []
  const expected = [...(lock?.skills ?? [])].sort()
  for (const adapter of ADAPTER_ROOTS) {
    const adapterPath = path.join(root, adapter)
    let entries
    try {
      entries = fs.readdirSync(adapterPath, { withFileTypes: true })
    } catch (error) {
      problems.push(`${adapter} is unreadable: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    const actual = entries.map(({ name }) => name).sort()
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      problems.push(`${adapter} contains an unexpected, missing, or stale adapter entry`)
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || !entry.isDirectory()) {
        problems.push(`${adapter}/${entry.name} must be a regular skill directory`)
        continue
      }
      const children = fs.readdirSync(path.join(adapterPath, entry.name), { withFileTypes: true })
      if (children.length !== 1 || children[0].name !== 'SKILL.md' ||
          children[0].isSymbolicLink() || !children[0].isFile()) {
        problems.push(`${adapter}/${entry.name} must contain only one regular SKILL.md adapter`)
      }
    }
  }
  return problems
}

export async function checkCompassProjection(root = repositoryRoot) {
  const inspected = inspectCompassProjection(root)
  const problems = [
    ...inspected.problems,
    ...(inspected.lock ? checkSkillAdapters(root, inspected.lock) : []),
  ]
  for (const relative of REPO_LOCAL_SKILLS) {
    if (!fs.existsSync(path.join(root, relative))) {
      problems.push(`repo-local skill is missing: ${relative}`)
    }
  }
  let agents
  try {
    agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8')
  } catch (error) {
    problems.push(`renovate-config AGENTS.md is unreadable: ${error instanceof Error ? error.message : String(error)}`)
    return problems
  }
  for (const reference of REQUIRED_AGENTS_ROUTES) {
    if (!agents.includes(reference)) {
      problems.push(`AGENTS.md does not route to required authority or skill: ${reference}`)
    }
  }
  return problems
}

if (isMainModule(import.meta.url)) {
  const problems = await checkCompassProjection()
  if (problems.length > 0) {
    console.error(`Compass projection check failed:\n- ${problems.join('\n- ')}`)
    process.exitCode = 1
  } else {
    const lock = JSON.parse(fs.readFileSync(path.join(repositoryRoot, '.compass/compass.lock.json'), 'utf8'))
    console.log(`Compass projection matches ${lock.source.commit} (${lock.artifact.sha256}, ${lock.skills.length} skills).`)
  }
}
