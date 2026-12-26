import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import {
  assertGithubActionsRewriteTemplates,
  assertGithubActionsShaExtraction,
  extractionArguments,
  extractionEnvironment,
  parseExtractedDependencies,
  parseExtractedDependencyDetails,
} from './check-renovate-extraction.mjs'

test('the provisioned pinned runtime uses local extract-only mode', () => {
  assert.deepEqual(extractionArguments(), [
    '--platform=local',
    '--dry-run=extract',
    '--require-config=required',
  ])
})

test('extraction environment drops ambient Renovate and log policy', () => {
  const environment = extractionEnvironment(
    { PATH: '/bin', RENOVATE_TOKEN: 'secret', LOG_LEVEL: 'trace' },
    '/tmp/private-fixture'
  )
  assert.equal(environment.PATH, '/bin')
  assert.equal(environment.RENOVATE_TOKEN, undefined)
  assert.equal(environment.LOG_FORMAT, 'json')
  assert.equal(environment.LOG_LEVEL, 'debug')
  assert.equal(environment.RENOVATE_BASE_DIR, path.join('/tmp/private-fixture', 'base'))
})

test('structured extraction records inherit their package-file manager', () => {
  const output = [
    'npx diagnostic',
    JSON.stringify({
      msg: 'Extracted dependencies',
      packageFiles: {
        npm: [{ packageFile: 'package.json', deps: [{ depName: 'is-number', currentValue: '7.0.0' }] }],
        regex: [{ packageFile: '.renovate-version', deps: [{ depName: 'renovate', currentValue: '1.2.3' }] }],
      },
    }),
  ].join('\n')
  const found = parseExtractedDependencies(output)
  assert.deepEqual(found, [
    { manager: 'custom.regex', packageFile: '.renovate-version', depName: 'renovate', currentValue: '1.2.3', currentDigest: '' },
    { manager: 'npm', packageFile: 'package.json', depName: 'is-number', currentValue: '7.0.0', currentDigest: '' },
  ])
})

const GITHUB_ACTIONS_TEMPLATE =
  '{{depName}}@{{#if newDigest}}{{newDigest}}{{#if newValue}} # {{newValue}}{{/if}}{{/if}}{{#unless newDigest}}{{newValue}}{{/unless}}'
const GITHUB_WORKFLOW_TEMPLATE =
  '{{depName}}/.github/workflows/reusable.yml@{{#if newDigest}}{{newDigest}}{{#if newValue}} # {{newValue}}{{/if}}{{/if}}{{#unless newDigest}}{{newValue}}{{/unless}}'

function sampleGithubActionsDetails() {
  return [
    {
      manager: 'github-actions',
      packageFile: '.github/workflows/fixture.yml',
      depName: 'actions/checkout',
      depType: 'action',
      datasource: 'github-tags',
      currentValue: 'v7.0.1',
      currentDigest: '3d3c42e5aac5ba805825da76410c181273ba90b1',
      replaceString: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
      autoReplaceStringTemplate: GITHUB_ACTIONS_TEMPLATE,
    },
    {
      manager: 'github-actions',
      packageFile: '.github/workflows/fixture.yml',
      depName: 'actions/example',
      depType: 'workflow',
      datasource: 'github-tags',
      currentValue: 'v1.0.0',
      currentDigest: '1111111111111111111111111111111111111111',
      replaceString: 'actions/example/.github/workflows/reusable.yml@1111111111111111111111111111111111111111 # v1.0.0',
      autoReplaceStringTemplate: GITHUB_WORKFLOW_TEMPLATE,
    },
    {
      manager: 'github-actions',
      packageFile: '.github/workflows/fixture.yml',
      depName: 'actions/setup-node',
      depType: 'action',
      datasource: 'github-tags',
      currentValue: 'v6',
      currentDigest: '249970729cb0ef3589644e2896645e5dc5ba9c38',
      replaceString: 'actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6',
      autoReplaceStringTemplate: GITHUB_ACTIONS_TEMPLATE,
    },
    {
      manager: 'github-actions',
      packageFile: '.github/workflows/fixture.yml',
      depName: 'actions/upload-artifact',
      depType: 'action',
      datasource: 'github-tags',
      currentValue: 'v4',
      currentDigest: '',
      replaceString: 'actions/upload-artifact@v4',
      autoReplaceStringTemplate: GITHUB_ACTIONS_TEMPLATE,
    },
  ]
}

function offlineGithubActionsTemplateCompiler(template, context) {
  let prefix
  if (template === GITHUB_ACTIONS_TEMPLATE) prefix = context.depName
  else if (template === GITHUB_WORKFLOW_TEMPLATE) prefix = `${context.depName}/.github/workflows/reusable.yml`
  else assert.fail(`unexpected template: ${template}`)
  if (context.newDigest) {
    return `${prefix}@${context.newDigest}${context.newValue ? ` # ${context.newValue}` : ''}`
  }
  return `${prefix}@${context.newValue}`
}

test('parseExtractedDependencyDetails preserves github-actions metadata and templates', () => {
  const output = JSON.stringify({
    msg: 'Extracted dependencies',
    packageFiles: {
      'github-actions': [
        {
          packageFile: '.github/workflows/fixture.yml',
          deps: sampleGithubActionsDetails().map(({ manager: _manager, packageFile: _file, ...dep }) => dep),
        },
      ],
    },
  })
  assert.deepEqual(parseExtractedDependencyDetails(output), sampleGithubActionsDetails())
})

test('assertGithubActionsShaExtraction accepts valid SHA-pinned and tag-only workflow refs', () => {
  const extracted = assertGithubActionsShaExtraction(sampleGithubActionsDetails())
  assert.equal(extracted.fullSha.depType, 'action')
  assert.equal(extracted.fullSha.currentValue, 'v7.0.1')
  assert.equal(extracted.majorOnlySha.depType, 'action')
  assert.equal(extracted.majorOnlySha.currentValue, 'v6')
  assert.equal(extracted.tagOnly.depType, 'action')
  assert.equal(extracted.tagOnly.currentDigest, '')
  assert.equal(extracted.reusableWorkflow.depType, 'workflow')
  assert.equal(extracted.reusableWorkflow.currentValue, 'v1.0.0')
})

test('assertGithubActionsShaExtraction rejects missing comments, wrong depType, bad digests, wrong datasource, or stripped replaceString', () => {
  const mutations = [
    ['wrong depType on action ref', (deps) => { deps[0].depType = 'workflow' }],
    ['wrong depType on reusable workflow ref', (deps) => { deps[1].depType = 'action' }],
    ['missing full-SHA comment value', (deps) => { deps[0].currentValue = '' }],
    ['non-40-char digest', (deps) => { deps[0].currentDigest = '3d3c42e5' }],
    ['wrong datasource', (deps) => { deps[0].datasource = 'github-releases' }],
    ['replaceString dropping comment', (deps) => { deps[0].replaceString = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1' }],
    ['reusable workflow replaceString dropping path', (deps) => { deps[1].replaceString = 'actions/example@1111111111111111111111111111111111111111 # v1.0.0' }],
    ['missing autoReplaceStringTemplate', (deps) => { deps[2].autoReplaceStringTemplate = '' }],
    ['unexpected digest on tag-only ref', (deps) => { deps[3].currentDigest = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
    ['missing action entry', (deps) => { deps.pop() }],
  ]

  for (const [label, mutate] of mutations) {
    const details = sampleGithubActionsDetails()
    mutate(details)
    assert.throws(() => assertGithubActionsShaExtraction(details), label)
  }
})

test('assertGithubActionsRewriteTemplates verifies SHA-pinned and pinDigest template rendering', () => {
  const extracted = assertGithubActionsShaExtraction(sampleGithubActionsDetails())
  const rendered = assertGithubActionsRewriteTemplates(extracted, offlineGithubActionsTemplateCompiler)
  assert.equal(rendered.fullShaRendered, 'actions/checkout@11d5960a11111111111111111111111111111111 # v7.0.2')
  assert.equal(rendered.majorOnlyRendered, 'actions/setup-node@2222222222222222222222222222222222222222 # v7')
  assert.equal(rendered.pinDigestRendered, 'actions/upload-artifact@3333333333333333333333333333333333333333 # v4')
  assert.equal(
    rendered.reusableWorkflowRendered,
    'actions/example/.github/workflows/reusable.yml@4444444444444444444444444444444444444444 # v1.1.0'
  )

  assert.throws(
    () => assertGithubActionsRewriteTemplates(extracted, (_template, context) => `${context.depName}@${context.newDigest}`),
    /owner\/action@<newDigest> # <newValue>/
  )
  assert.throws(
    () =>
      assertGithubActionsRewriteTemplates(extracted, (template, context) =>
        context.depName === 'actions/upload-artifact'
          ? `${context.depName}@${context.newDigest}`
          : offlineGithubActionsTemplateCompiler(template, context)
      ),
    /owner\/action@<newDigest> # <original ref>/
  )
  assert.throws(
    () =>
      assertGithubActionsRewriteTemplates(extracted, (template, context) =>
        context.depName === 'actions/example'
          ? `${context.depName}@${context.newDigest} # ${context.newValue}`
          : offlineGithubActionsTemplateCompiler(template, context)
      ),
    /owner\/repo\/\.github\/workflows\/<file>@<newDigest> # <newValue>/
  )
})
