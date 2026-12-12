/**
 * Client-bundle build for the working-activity web surface (tsdown).
 *
 * Standalone mirror of the official `clientBundle` preset
 * (packages/client/tsdown.client.ts in deepseek-harness): emits the
 * closure-factory artifact the web shell's module table loads —
 * `window.__ModuleLoader__.load({ id, factory })` with externals resolved
 * through the injected require. CSS Modules are compiled by lightningcss and
 * auto-inject a `<style data-plugin>` tag at factory execution, exactly like
 * the official preset.
 *
 * Externals MUST match the shell's platform seed table (the web client's
 * frozen module table); any other @deepseek-ai value import is a bundle
 * purity error — cross-plugin value imports would inline a duplicate runtime
 * instance or require a specifier the table cannot answer.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, dirname, relative, resolve as resolvePath, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UserConfig } from 'tsdown'
import { transform } from 'lightningcss'

/**
 * The module specifiers the RC2 web shell shares into its frozen module table.
 *
 * Source: `@deepseek-ai/dsh-web-frontend@0.2.1-rc.2`
 * `dist/assets/index-CN7NIWNw.js:190` (`function SZ(){return{...}}`). The 0.1.x
 * members `dsh-client-web-react`, `dsh-client-ui-attachment` and
 * `dsh-client-schema-form` are gone from that table; on 0.2.x
 * `dsh-client-ui-slots` survives as a seed only (it is not a dsh-web-app
 * runtime dependency and declares no `dsh.client` boot row of its own).
 *
 * 0.3.0 (alpha.1, rc.1) keeps exactly this baseline but splits its suppliers:
 * the shell's static table (`dsh-web-frontend@0.3.0-rc.1`, `function rw()`)
 * seeds only cordis, zod and dsh-client-store; the `immediately` row
 * `dsh-client-ui-react` provides react, react/jsx-runtime, react-dom,
 * react-dom/client and @tanstack/react-virtual (React 19); and ui-slots /
 * ui-primitives / ui-dockkit are `immediately` rows answering their own names
 * (upstream packages/client/web README, "The shared module table").
 */
const PLATFORM_MODULES = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  'zod', '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
] as const

/**
 * Externals resolved from the loader module table (the platform seed words).
 *
 * The retired `@deepseek-ai/dsh-client-runtime/client` exemption is gone with the
 * transport it served: keeping a dead allowance here would let a future import of
 * that frozen package resolve instead of failing the bundle purity gate, and the
 * client half must never reach for it again (see src/client/activity.ts).
 */
const CLIENT_EXTERNALS: readonly string[] = [
  ...PLATFORM_MODULES,
]

/** Virtual-id wrapper keeping module CSS away from tsdown's own css pipeline. */
const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

/**
 * Package root: virtual module ids carry the css path RELATIVE to here
 * (posix-normalized), so the emitted bundle's region comments stay
 * machine-independent — an absolute id would brand the builder's filesystem
 * layout into the published artifact and break reproducibility.
 */
const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))

/** Wire/type layers a client bundle may inline (browser-safe contracts, no shared runtime identity). */
const INLINE_SAFE = /^@deepseek-ai\/dsh-(host-apiproxy|session|llm|tools|brand)(\/|$)/

/** Vendored framework libraries rescoped into @deepseek-ai (no cross-plugin runtime identity). */
const VENDORED_LIBRARY = /^@deepseek-ai\/(cosmokit|schemastery)(\/|$)/

/** Generated descriptor/codec contribution with no shared runtime identity. */
const GENERATED_REMOTE = /^@deepseek-ai\/dsh-[a-z0-9]+(?:-[a-z0-9]+)*\/remote$/

const config: UserConfig = {
  name: 'dsh-working-activity/client',
  entry: { client: 'src/client/index.ts' },
  // Browser bundle lands next to the node-half output (single lib/ artifact
  // dir; entryFileNames pins it exactly to lib/client.js).
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  dts: false,
  sourcemap: true,
  clean: false,
  external: [...CLIENT_EXTERNALS],
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
  },
  // tsdown auto-externalizes package dependencies; only the loader table can
  // answer a require() at runtime, so everything else must inline.
  noExternal: (id: string) => (CLIENT_EXTERNALS.includes(id) ? undefined : true),
  plugins: [{
    // Bundle purity gate: platform seed entries stay external, inline-safe
    // wire layers inline, every other @deepseek-ai value import is a build
    // error (type-only imports are erased and never reach this gate).
    name: 'wa-client-bundle-purity',
    resolveId(source: string) {
      if (!source.startsWith('@deepseek-ai/')) return null
      if (CLIENT_EXTERNALS.includes(source)) return null
      if (VENDORED_LIBRARY.test(source)) return null
      if (INLINE_SAFE.test(source) || GENERATED_REMOTE.test(source)) return null
      throw new Error(
        `client bundle purity: "${source}" is not a platform module, an inline-safe wire layer, or a generated /remote contribution — `
        + 'cross-plugin value imports are forbidden; collaborate through cordis services',
      )
    },
  }, {
    name: 'wa-css-modules-inline',
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith('.module.css')) return null
      const abs = importer !== undefined ? sourceAssetPath(source, importer) : source
      const rel = relative(PACKAGE_ROOT, abs).split(sep).join('/')
      return CSS_VIRTUAL_PREFIX + rel + CSS_VIRTUAL_SUFFIX
    },
    async load(virtualId: string) {
      if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
      const fileId = resolvePath(PACKAGE_ROOT, virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length))
      this.addWatchFile(fileId)
      const source = await readFile(fileId)
      const { code, exports: cssExports } = transform({
        filename: fileId,
        code: source,
        cssModules: { pattern: '[hash]_[local]' },
        minify: true,
      })
      const classMap: Record<string, string> = {}
      for (const [local, exp] of Object.entries(cssExports ?? {})) classMap[local] = exp.name
      const tagId = `${'dsh-working-activity'}/${basename(fileId)}`
      return [
        `const css = ${JSON.stringify(code.toString())};`,
        `const tagId = ${JSON.stringify(tagId)};`,
        'if (typeof document !== \'undefined\' && document.querySelector(\'style[data-plugin-css=\' + JSON.stringify(tagId) + \']\') === null) {',
        '  const tag = document.createElement(\'style\');',
        `  tag.dataset.plugin = ${JSON.stringify('dsh-working-activity')};`,
        '  tag.dataset.pluginCss = tagId;',
        '  tag.textContent = css;',
        '  document.head.appendChild(tag);',
        '}',
        `export default ${JSON.stringify(classMap)};`,
      ].join('\n')
    },
  }],
  outputOptions: {
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify('dsh-working-activity')}, factory: (require) => {`,
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

/** Resolve an emitted JS asset import against its source-tree counterpart. */
function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolvePath(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const marker = `${sep}lib${sep}types${sep}`
  const boundary = emitted.indexOf(marker)
  if (boundary < 0) return emitted
  return resolvePath(emitted.slice(0, boundary), 'src', emitted.slice(boundary + marker.length))
}

export default config
