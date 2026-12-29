#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { findPinnedRenovateRoot, importRenovateModule } from './pinned-renovate-runtime.mjs'
import { readRenovateVersion } from './renovate-runtime.mjs'

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixtureRoot = path.join(repositoryRoot, 'tools/fixtures/dependency-extraction')
const SHA_PATTERN = /^[0-9a-f]{40}$/u
const WORKFLOW_FIXTURE_PATH = '.github/workflows/fixture.yml'
const EXPECTED_GITHUB_ACTIONS_REFS = Object.freeze({
  fullSha: Object.freeze({
    depName: 'actions/checkout',
    depType: 'action',
    currentValue: 'v7.0.1',
    currentDigest: '3d3c42e5aac5ba805825da76410c181273ba90b1',
    replaceString: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  }),
  majorOnlySha: Object.freeze({
    depName: 'actions/setup-node',
    depType: 'action',
    currentValue: 'v6',
    currentDigest: '249970729cb0ef3589644e2896645e5dc5ba9c38',
    replaceString: 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6',
  }),
  tagOnly: Object.freeze({
    depName: 'actions/upload-artifact',
    depType: 'action',
    currentValue: 'v4',
    currentDigest: '',
    replaceString: 'actions/upload-artifact@v4',
  }),
  reusableWorkflow: Object.freeze({
    depName: 'actions/example',
    depType: 'workflow',
    currentValue: 'v1.0.0',
    currentDigest: '1111111111111111111111111111111111111111',
    replaceString: 'actions/example/.github/workflows/reusable.yml@1111111111111111111111111111111111111111 # v1.0.0',
  }),
})
const EXPECTED = Object.freeze([
  { manager: 'npm', depName: 'is-number' },
  { manager: 'dockerfile', depName: 'ubuntu' },
  { manager: 'docker-compose', depName: 'postgres' },
  { manager: 'github-actions', depName: 'actions/checkout' },
  { manager: 'github-actions', depName: 'actions/setup-node' },
  { manager: 'github-actions', depName: 'actions/upload-artifact' },
  { manager: 'github-actions', depName: 'actions/example' },
  { manager: 'github-actions', depName: 'ghcr.io/gitleaks/gitleaks' },
  { manager: 'github-actions', depName: 'ubuntu' },
  { manager: 'nodenv', depName: 'node' },
  { manager: 'nvm', depName: 'node' },
  { manager: 'mise', depName: 'node' },
  { manager: 'mise', depName: 'pnpm' },
  { manager: 'mise', depName: 'python' },
  { manager: 'asdf', depName: 'python' },
  { manager: 'pyenv', depName: 'python' },
  { manager: 'renovate-config', depName: 'jasondockery/renovate-config' },
  { manager: 'custom.regex', depName: 'renovate' },
  { manager: 'custom.regex', depName: '@opennextjs/aws' },
])
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024

export function extractionArguments() {
  return [
    '--platform=local',
    '--dry-run=extract',
    '--require-config=required',
  ]
}

export function extractionEnvironment(source, tempRoot) {
  const environment = Object.fromEntries(
    Object.entries(source).filter(([name]) => !name.startsWith('RENOVATE_') && !name.startsWith('LOG_'))
  )
  return {
    ...environment,
    LOG_FORMAT: 'json',
    LOG_LEVEL: 'debug',
    NO_COLOR: '1',
    RENOVATE_BASE_DIR: path.join(tempRoot, 'base'),
    RENOVATE_CACHE_DIR: path.join(tempRoot, 'cache'),
  }
}

function visitPackageFiles(value, found, includeDetails = false) {
  if (Array.isArray(value)) {
    for (const entry of value) visitPackageFiles(entry, found, includeDetails)
    return
  }
  if (value === null || typeof value !== 'object') return
  if (value.packageFiles && typeof value.packageFiles === 'object' && !Array.isArray(value.packageFiles)) {
    for (const [rawManager, files] of Object.entries(value.packageFiles)) {
      const manager = rawManager === 'regex' ? 'custom.regex' : rawManager
      for (const packageFile of Array.isArray(files) ? files : []) {
        const relative = typeof packageFile.packageFile === 'string' ? packageFile.packageFile : ''
        for (const dependency of Array.isArray(packageFile.deps) ? packageFile.deps : []) {
          const depName = typeof dependency.depName === 'string' ? dependency.depName : dependency.packageName
          if (typeof depName !== 'string') continue
          const currentValue = typeof dependency.currentValue === 'string' ? dependency.currentValue : ''
          const currentDigest = typeof dependency.currentDigest === 'string' ? dependency.currentDigest : ''
          const base = {
            manager,
            packageFile: relative,
            depName,
            currentValue,
            currentDigest,
          }
          const record = includeDetails
            ? {
                ...base,
                depType: typeof dependency.depType === 'string' ? dependency.depType : '',
                datasource: typeof dependency.datasource === 'string' ? dependency.datasource : '',
                replaceString: typeof dependency.replaceString === 'string' ? dependency.replaceString : '',
                autoReplaceStringTemplate:
                  typeof dependency.autoReplaceStringTemplate === 'string' ? dependency.autoReplaceStringTemplate : '',
              }
            : base
          found.set(`${manager}\0${relative}\0${depName}\0${currentValue}\0${currentDigest}`, record)
        }
      }
    }
  }
  for (const child of Object.values(value)) visitPackageFiles(child, found, includeDetails)
}

function parseExtractedRecords(output, includeDetails) {
  const found = new Map()
  for (const line of output.split(/\r?\n/u)) {
    if (!line.startsWith('{')) continue
    try {
      const record = JSON.parse(line)
      if (record.msg === 'Extracted dependencies') visitPackageFiles(record, found, includeDetails)
    } catch {
      // npx and Renovate can emit non-JSON diagnostic lines around structured logs.
    }
  }
  return [...found.values()].sort((left, right) =>
    `${left.manager}\0${left.packageFile}\0${left.depName}\0${left.currentValue}\0${left.currentDigest}`.localeCompare(
      `${right.manager}\0${right.packageFile}\0${right.depName}\0${right.currentValue}\0${right.currentDigest}`
    )
  )
}

export function parseExtractedDependencies(output) {
  return parseExtractedRecords(output, false)
}

export function parseExtractedDependencyDetails(output) {
  return parseExtractedRecords(output, true)
}

export function assertGithubActionsShaExtraction(details) {
  const workflowDeps = details.filter(
    (entry) => entry.manager === 'github-actions' && entry.packageFile === WORKFLOW_FIXTURE_PATH
  )
  const byDepName = new Map(workflowDeps.map((entry) => [entry.depName, entry]))
  const extracted = {}

  for (const [key, expected] of Object.entries(EXPECTED_GITHUB_ACTIONS_REFS)) {
    const actual = byDepName.get(expected.depName)
    assert.ok(actual, `github-actions extraction must include ${expected.depName} from ${WORKFLOW_FIXTURE_PATH}`)
    assert.equal(
      actual.depType,
      expected.depType,
      `${expected.depName} must extract with depType ${expected.depType}`
    )
    assert.equal(
      actual.currentValue,
      expected.currentValue,
      `${expected.depName} currentValue must come from its version ref or comment`
    )
    assert.equal(
      actual.currentDigest,
      expected.currentDigest,
      `${expected.depName} currentDigest must match its SHA pin state`
    )
    if (expected.currentDigest) {
      assert.match(
        actual.currentDigest,
        SHA_PATTERN,
        `${expected.depName} currentDigest must be a 40-character hex SHA`
      )
    }
    assert.equal(actual.datasource, 'github-tags', `${expected.depName} must use datasource github-tags`)
    assert.equal(
      actual.replaceString,
      expected.replaceString,
      `${expected.depName} replaceString must preserve the comment and pin syntax`
    )
    assert.ok(
      typeof actual.autoReplaceStringTemplate === 'string' && actual.autoReplaceStringTemplate.length > 0,
      `${expected.depName} must expose an autoReplaceStringTemplate`
    )
    extracted[key] = actual
  }

  return extracted
}

export function assertGithubActionsRewriteTemplates(extracted, compileTemplate) {
  const nextFullDigest = '11d5960a11111111111111111111111111111111'
  const fullShaRendered = compileTemplate(extracted.fullSha.autoReplaceStringTemplate, {
    depName: extracted.fullSha.depName,
    newDigest: nextFullDigest,
    newValue: 'v7.0.2',
  })
  assert.equal(
    fullShaRendered,
    `${extracted.fullSha.depName}@${nextFullDigest} # v7.0.2`,
    'SHA-pinned action update must render owner/action@<newDigest> # <newValue>'
  )

  const nextMajorDigest = '2222222222222222222222222222222222222222'
  const majorOnlyRendered = compileTemplate(extracted.majorOnlySha.autoReplaceStringTemplate, {
    depName: extracted.majorOnlySha.depName,
    newDigest: nextMajorDigest,
    newValue: 'v7',
  })
  assert.equal(
    majorOnlyRendered,
    `${extracted.majorOnlySha.depName}@${nextMajorDigest} # v7`,
    'major-only SHA-pinned action update must preserve the major-only version comment'
  )

  const pinDigest = '3333333333333333333333333333333333333333'
  const pinDigestRendered = compileTemplate(extracted.tagOnly.autoReplaceStringTemplate, {
    depName: extracted.tagOnly.depName,
    newDigest: pinDigest,
    newValue: extracted.tagOnly.currentValue,
  })
  assert.equal(
    pinDigestRendered,
    `${extracted.tagOnly.depName}@${pinDigest} # ${extracted.tagOnly.currentValue}`,
    'pinDigest update must render owner/action@<newDigest> # <original ref>'
  )

  const nextWorkflowDigest = '4444444444444444444444444444444444444444'
  const reusableWorkflowRendered = compileTemplate(extracted.reusableWorkflow.autoReplaceStringTemplate, {
    depName: extracted.reusableWorkflow.depName,
    newDigest: nextWorkflowDigest,
    newValue: 'v1.1.0',
  })
  assert.equal(
    reusableWorkflowRendered,
    `${extracted.reusableWorkflow.depName}/.github/workflows/reusable.yml@${nextWorkflowDigest} # v1.1.0`,
    'reusable workflow update must render owner/repo/.github/workflows/<file>@<newDigest> # <newValue>'
  )

  return {
    fullShaRendered,
    majorOnlyRendered,
    pinDigestRendered,
    reusableWorkflowRendered,
  }
}

function copyFixture(targetRoot, repoRoot) {
  const copies = [
    ['package.json.fixture', 'package.json'],
    ['Dockerfile.fixture', 'Dockerfile'],
    ['compose.yaml.fixture', 'compose.yaml'],
    ['workflow.yml.fixture', '.github/workflows/fixture.yml'],
    ['renovate.json.fixture', 'renovate.json'],
    ['.node-version.fixture', '.node-version'],
    ['.nvmrc.fixture', '.nvmrc'],
    ['mise.toml.fixture', 'mise.toml'],
    ['.tool-versions.fixture', '.tool-versions'],
    ['.python-version.fixture', '.python-version'],
    ['opennext.ts.fixture', 'packages/aws/src/opennext.ts'],
  ]
  for (const [source, destination] of copies) {
    const target = path.join(targetRoot, destination)
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 })
    fs.copyFileSync(path.join(fixtureRoot, source), target)
  }
  fs.copyFileSync(path.join(repoRoot, '.renovate-version'), path.join(targetRoot, '.renovate-version'))
}

export async function checkExtraction({
  repoRoot = repositoryRoot,
  run = spawnSync,
  environment = process.env,
  output = console,
} = {}) {
  const version = readRenovateVersion(repoRoot)
  const runtimeRoot = findPinnedRenovateRoot(environment)
  const runtimeManifest = JSON.parse(fs.readFileSync(path.join(runtimeRoot, 'package.json'), 'utf8'))
  if (runtimeManifest.version !== version) throw new Error('PATH Renovate does not match .renovate-version')
  const { compile: compileTemplate } = await importRenovateModule(runtimeRoot, 'util/template/index.js')
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'renovate-extraction-'))
  try {
    fs.chmodSync(tempRoot, 0o700)
    copyFixture(tempRoot, repoRoot)
    const result = run('renovate', extractionArguments(), {
      cwd: tempRoot,
      encoding: 'utf8',
      env: extractionEnvironment(environment, tempRoot),
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: 120_000,
    })
    if (result.error) throw new Error(`could not run pinned Renovate extraction: ${result.error.message}`)
    if (result.status !== 0) {
      throw new Error(`pinned Renovate extraction exited ${String(result.status)}: ${(result.stderr || result.stdout || '').trim()}`)
    }

    const combinedOutput = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
    const found = parseExtractedDependencies(combinedOutput)
    const pairs = new Set(found.map(({ manager, depName }) => `${manager}\0${depName}`))
    const missing = EXPECTED.filter(({ manager, depName }) => !pairs.has(`${manager}\0${depName}`))
    if (missing.length > 0) {
      throw new Error(
        `pinned Renovate extraction missed: ${missing.map(({ manager, depName }) => `${manager}:${depName}`).join(', ')}`
      )
    }
    const details = parseExtractedDependencyDetails(combinedOutput)
    const githubActions = assertGithubActionsShaExtraction(details)
    assertGithubActionsRewriteTemplates(githubActions, compileTemplate)
    output.log(
      `ok: Renovate ${version} extracted ${EXPECTED.length} required manager/dependency pairs and verified SHA-pinned GitHub Actions extraction and rewrite templates`
    )
    return { ok: true, version, found }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  try {
    await checkExtraction()
  } catch (error) {
    console.error(`dependency extraction contract failed: ${error.message}`)
    process.exitCode = 1
  }
}
