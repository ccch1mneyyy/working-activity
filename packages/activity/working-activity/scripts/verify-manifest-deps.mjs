#!/usr/bin/env node
/**
 * Verification: framework packages (@deepseek-ai/*, react) are provided by the
 * dsh host, never materialized into a profile. Three assertions:
 *
 * 1. `dependencies` / `optionalDependencies` must not contain any framework
 *    package — a plain dependency makes pnpm install a real copy into the
 *    profile's node_modules, shadowing the host fallback tree and splitting
 *    module identity (the dsh-TUI#198 failure mode).
 * 2. Every entry in `peerDependencies` must be marked `{ "optional": true }` in
 *    `peerDependenciesMeta` (and `peerDependenciesMeta` must not carry orphan
 *    entries). Optional framework peers keep `pnpm` (`auto-install-peers`) from
 *    materializing duplicate host copies and keep absent host peers (such as
 *    frozen `dsh-invariants` on DSH 0.2.1+) non-blocking.
 * 3. Every peerDependency must have a devDependency mirror that satisfies at
 *    least one advertised peer alternative under SemVer 2.0.0 ordering (patch
 *    and prerelease included). Lockstep Host peers must exactly match the
 *    dsh-agent-loop baseline, with one documented skew: `dsh-invariants` stays
 *    frozen at 0.2.0-rc.2 (no 0.2.1+ / 0.2.2+ release exists).
 *
 * Exits non-zero on any assertion failure.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const FRAMEWORK = /^@deepseek-ai\/|^react(-dom)?$/
const HOST_LOCKSTEP_PEERS = new Set([
  '@deepseek-ai/dsh-agent',
  '@deepseek-ai/dsh-invariants',
  '@deepseek-ai/dsh-session',
  '@deepseek-ai/dsh-system-prompt',
])
const HOST_BASELINE_ANCHOR = '@deepseek-ai/dsh-agent-loop'

/** Host peers whose release line stayed frozen below the current baseline; value is the allowed mirror. */
const HOST_VERSION_SKEW = new Map([
  ['@deepseek-ai/dsh-invariants', '0.2.0-rc.2'],
])

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/

/** Parse a concrete SemVer 2.0.0 version string. */
function parseSemver(raw) {
  const match = SEMVER_RE.exec(raw.trim())
  if (match === null) return null
  const pre = match[4]
    ? match[4].split('.').map(id => (/^\d+$/.test(id) ? Number(id) : id))
    : []
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre,
  }
}

/** Standard SemVer 2.0.0 precedence comparison (-1, 0, 1). */
function compareSemver(a, b) {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  const len = Math.max(a.pre.length, b.pre.length)
  for (let i = 0; i < len; i += 1) {
    if (i >= a.pre.length) return -1
    if (i >= b.pre.length) return 1
    const left = a.pre[i]
    const right = b.pre[i]
    if (left === right) continue
    const leftNum = typeof left === 'number'
    const rightNum = typeof right === 'number'
    if (leftNum && rightNum) return left < right ? -1 : 1
    if (leftNum !== rightNum) return leftNum ? -1 : 1
    return left < right ? -1 : 1
  }
  return 0
}

function sameTuple(a, b) {
  return a.major === b.major && a.minor === b.minor && a.patch === b.patch
}

function belowTuple(v, upper) {
  if (v.major !== upper.major) return v.major < upper.major
  if (v.minor !== upper.minor) return v.minor < upper.minor
  return v.patch < upper.patch
}

/** Evaluate one SemVer comparator (`^`, `~`, `>=`, `>`, `<=`, `<`, `=`, or exact) against concrete version `v`. */
function satisfiesComparator(v, rawComp) {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(rawComp.trim())
  if (match === null) return false
  const op = match[1] ?? '='
  const base = parseSemver(match[2])
  if (base === null) return false
  if (op === '=') return compareSemver(v, base) === 0
  if (op === '>=') return compareSemver(v, base) >= 0
  if (op === '>') return compareSemver(v, base) > 0
  if (op === '<=') return compareSemver(v, base) <= 0
  if (op === '<') return compareSemver(v, base) < 0
  if (op === '~') {
    const upper = { major: base.major, minor: base.minor + 1, patch: 0 }
    return compareSemver(v, base) >= 0 && belowTuple(v, upper)
  }
  if (op === '^') {
    const upper = base.major > 0
      ? { major: base.major + 1, minor: 0, patch: 0 }
      : base.minor > 0
        ? { major: 0, minor: base.minor + 1, patch: 0 }
        : { major: 0, minor: 0, patch: base.patch + 1 }
    return compareSemver(v, base) >= 0 && belowTuple(v, upper)
  }
  return false
}

/**
 * Whether a concrete dev mirror satisfies at least one advertised peer
 * alternative under standard npm/pnpm SemVer semantics (a prerelease mirror
 * only matches an alternative that carries a prerelease on the same
 * major.minor.patch tuple, and respects patch & prerelease ordering).
 */
function rangeAllows(range, mirror) {
  const wanted = parseSemver(mirror.trim().replace(/^[~^=]\s*/, ''))
  if (wanted === null) return false
  return range.split('||').some((alternative) => {
    const comparators = alternative.trim().split(/\s+/).filter(Boolean)
    if (comparators.length === 0) return false
    if (wanted.pre.length > 0) {
      const hasMatchingPreTuple = comparators.some((comp) => {
        const parsed = parseSemver(comp.replace(/^(?:\^|~|>=|<=|>|<|=)/, ''))
        return parsed !== null && parsed.pre.length > 0 && sameTuple(wanted, parsed)
      })
      if (!hasMatchingPreTuple) return false
    }
    return comparators.every(comp => satisfiesComparator(wanted, comp))
  })
}

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

for (const field of ['dependencies', 'optionalDependencies']) {
  const offenders = Object.keys(manifest[field] ?? {}).filter(name => FRAMEWORK.test(name))
  assert.deepEqual(
    offenders, [],
    `${field} must not contain framework packages (host-provided): ${offenders.join(', ')} — `
    + 'move them to peerDependencies with a devDependencies mirror',
  )
}

const peers = manifest.peerDependencies ?? {}
const peerMeta = manifest.peerDependenciesMeta ?? {}
const devs = manifest.devDependencies ?? {}
const hostBaseline = devs[HOST_BASELINE_ANCHOR]
assert.ok(hostBaseline, `devDependencies has no ${HOST_BASELINE_ANCHOR} Host baseline`)

for (const [name, range] of Object.entries(peers)) {
  assert.equal(
    peerMeta[name]?.optional,
    true,
    `peerDependency ${name} must declare { "optional": true } in peerDependenciesMeta`,
  )
  assert.ok(
    name in devs,
    `peerDependency ${name} has no devDependencies mirror — local build would resolve nothing`,
  )
  if (HOST_LOCKSTEP_PEERS.has(name)) {
    const allowed = HOST_VERSION_SKEW.get(name) ?? hostBaseline
    assert.equal(
      devs[name], allowed,
      `${name} dev range ${devs[name]} must match ${HOST_BASELINE_ANCHOR} ${hostBaseline}`
      + (HOST_VERSION_SKEW.has(name) ? ` (or its documented skew ${allowed})` : ''),
    )
  }
  assert.ok(
    rangeAllows(range, devs[name]),
    `peer/dev mismatch for ${name}: peer "${range}" does not satisfy dev mirror "${devs[name]}"`,
  )
}

const orphanPeerMeta = Object.keys(peerMeta).filter(name => !(name in peers))
assert.deepEqual(
  orphanPeerMeta, [],
  `peerDependenciesMeta contains entries absent from peerDependencies: ${orphanPeerMeta.join(', ')}`,
)

console.log(
  `verify-manifest-deps: OK (${Object.keys(peers).length} optional peers mirrored; Host dev baseline ${hostBaseline})`,
)
