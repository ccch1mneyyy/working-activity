#!/usr/bin/env node
/**
 * Verification: registerActivityEventType registers `activity/status` into
 * EVERY reachable dsh-session copy — including the VALIDATOR copy, the
 * physical duplicate that dsh-session-persistence resolves under nested /
 * split-tree layouts and that neither top-level anchor can reach
 * (working-activity#4, gap one).
 *
 * Fixture: a fabricated CLI tree whose @deepseek-ai/dsh-session-persistence
 * carries its own nested, physically distinct dsh-session copy. The old
 * two-anchor top-level-only behavior is replayed as a negative control —
 * it must leave the validator copy untouched — before the real call must
 * cover all three Sets (own tree, fixture top level, fixture nested).
 *
 * The CLI-tree copy is exercised by pointing argv[1] at the fixture bin —
 * the exact anchor the production code uses. Exits non-zero on any
 * assertion failure.
 */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const ownReq = createRequire(import.meta.url)
const ownKnown = ownReq('@deepseek-ai/dsh-session').KNOWN_SESSION_EVENT_TYPES

// --- Split-tree fixture -----------------------------------------------------
// <tmp>/cli/bin.js                                  argv[1] anchor
// <tmp>/node_modules/@deepseek-ai/dsh-session       copy A (CLI top level)
// <tmp>/node_modules/@deepseek-ai/dsh-session-persistence
//   └─ node_modules/@deepseek-ai/dsh-session        copy B (validator's copy)
const fixture = mkdtempSync(join(tmpdir(), 'wa-split-tree-'))
try {
  const sessionSrc = dirname(realpathSync(ownReq.resolve('@deepseek-ai/dsh-session/package.json')))
  const copyA = join(fixture, 'node_modules', '@deepseek-ai', 'dsh-session')
  const persistenceRoot = join(fixture, 'node_modules', '@deepseek-ai', 'dsh-session-persistence')
  const copyB = join(persistenceRoot, 'node_modules', '@deepseek-ai', 'dsh-session')

  mkdirSync(join(fixture, 'cli'), { recursive: true })
  const cliBin = join(fixture, 'cli', 'bin.js')
  writeFileSync(cliBin, '// fixture CLI entry\n')
  cpSync(sessionSrc, copyA, { recursive: true })
  cpSync(sessionSrc, copyB, { recursive: true })
  // The copies' own imports (cordis & co.) resolve by walking up to the
  // fixture's node_modules — mirror every declared dependency/peer from the
  // resolved dsh-session manifest so the fixture tree is self-contained across
  // host releases (e.g. 0.2.2-rc.5 added @deepseek-ai/dsh-util-values).
  // Use 'junction' on Windows so directory links succeed without elevation.
  const fixtureNodeModules = join(fixture, 'node_modules')
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  const sessionManifest = JSON.parse(readFileSync(join(sessionSrc, 'package.json'), 'utf8'))
  const sessionDeps = new Set([
    ...Object.keys(sessionManifest.dependencies ?? {}),
    ...Object.keys(sessionManifest.peerDependencies ?? {}),
    ...Object.keys(sessionManifest.optionalDependencies ?? {}),
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh-brand',
    '@deepseek-ai/dsh-llm',
    '@deepseek-ai/dsh-scope',
    '@deepseek-ai/dsh-typert-protocol',
    '@deepseek-ai/dsh-invariants',
    '@deepseek-ai/dsh-util-values',
  ])
  const sessionReq = createRequire(join(sessionSrc, 'package.json'))
  for (const dep of sessionDeps) {
    try {
      const target = dirname(realpathSync(sessionReq.resolve(`${dep}/package.json`)))
      const linkPath = join(fixtureNodeModules, ...dep.split('/'))
      if (existsSync(linkPath)) continue
      mkdirSync(dirname(linkPath), { recursive: true })
      symlinkSync(target, linkPath, linkType)
    } catch {
      // Not installed in this dev tree — the copies only fail if they actually import it.
    }
  }
  writeFileSync(join(persistenceRoot, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-session-persistence', version: '0.0.0-fixture',
    type: 'module', main: 'index.js', exports: { '.': './index.js' },
  }))
  writeFileSync(join(persistenceRoot, 'index.js'), '// fixture persistence entry\n')

  const knownA = createRequire(cliBin)('@deepseek-ai/dsh-session').KNOWN_SESSION_EVENT_TYPES
  const knownB = createRequire(join(persistenceRoot, 'index.js'))('@deepseek-ai/dsh-session').KNOWN_SESSION_EVENT_TYPES
  assert.notEqual(realpathSync(ownReq.resolve('@deepseek-ai/dsh-session')), realpathSync(join(copyB, 'lib', 'index.js')),
    'precondition: validator copy is a distinct physical copy')

  // Clean slate in all three Sets.
  for (const known of [ownKnown, knownA, knownB]) known.delete('activity/status')

  // Negative control: the pre-#4 behavior (top-level registration per anchor,
  // no validator walk) leaves the validator's copy unregistered — the exact
  // profile✓ / cli✓ / validator✗ gap from dsh-TUI#163's split-tree fixture.
  knownA.add('activity/status')
  assert.equal(knownA.has('activity/status'), true, 'negative control: CLI top-level copy registered')
  assert.equal(knownB.has('activity/status'), false, 'negative control: validator copy still untouched')

  // The real registration: argv[1] points at the fixture CLI bin.
  const { registerActivityEventType } = await import('../lib/types/registration.js')
  process.argv[1] = cliBin
  registerActivityEventType()

  assert.equal(ownKnown.has('activity/status'), true, 'own-tree copy registered')
  assert.equal(knownA.has('activity/status'), true, 'fixture CLI copy registered')
  assert.equal(knownB.has('activity/status'), true, 'validator copy registered (the #4 walk edge)')

  // Idempotent: a second call must not throw or corrupt any set.
  registerActivityEventType()
  assert.equal(knownB.has('activity/status'), true, 'second call keeps the registration')

  // Optional legacy probe: a real harness checkout's CLI tree, driven purely
  // by DSH_CLI_BIN — skipped when the env is unset.
  const realCliBin = process.env.DSH_CLI_BIN
  if (realCliBin === undefined || realCliBin.length === 0) {
    console.log('verify-registration: SKIP real-CLI-tree probe (DSH_CLI_BIN unset)')
  } else {
    const realCliKnown = createRequire(realCliBin)('@deepseek-ai/dsh-session').KNOWN_SESSION_EVENT_TYPES
    realCliKnown.delete('activity/status')
    registerActivityEventType()
    assert.equal(realCliKnown.has('activity/status'), false,
      'fixture argv[1] must not leak into an unrelated CLI tree')
  }

  console.log('verify-registration: OK (own + CLI + validator copies covered)')
} finally {
  rmSync(fixture, { recursive: true, force: true })
}
