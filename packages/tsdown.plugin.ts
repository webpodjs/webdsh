/**
 * tsdown configs of a WebDSH plugin package: its Host half (`lib/index.js`, ESM, for the Host's Node) and its
 * Client half (`lib/client.js`), a DSH Client bundle: one `window.__ModuleLoader__.load({ id, factory })` call whose
 * factory takes the loader's `require`. The Client half leaves React, Cordis and every DSH package to the loader's
 * module table (one instance each in the page) and bundles anything else. `*.module.css` compiles with lightningcss
 * into a class map and a `<style data-plugin-css>` the bundle adds to the document once.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import type { UserConfig } from 'tsdown'

type RolldownPlugin = NonNullable<UserConfig['plugins']>

/** Modules the page's module loader provides; a Client bundle requires them rather than carrying a copy. */
const LOADER_MODULES = /^(?:react(?:-dom)?(?:\/.*)?|@deepseek-ai\/.+)$/u

const CSS_PREFIX = '\0webdsh-css:'

function cssModules(id: string, dir: string): RolldownPlugin {
  // Resolved from the package, which lists it among its devDependencies; this file sits outside any package.
  const { transform } = createRequire(join(dir, 'package.json'))('lightningcss') as typeof import('lightningcss')
  return {
    name: 'webdsh-css-modules',
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith('.module.css') || importer === undefined) return null
      return CSS_PREFIX + join(importer, '..', source) + '.js'
    },
    load(moduleId: string) {
      if (!moduleId.startsWith(CSS_PREFIX)) return null
      const file = moduleId.slice(CSS_PREFIX.length, -'.js'.length)
      const prefix = basename(file, '.module.css').replace(/[^A-Za-z0-9]/gu, '') + '_'
      const { code, exports } = transform({
        filename: file, code: readFileSync(file), minify: true, cssModules: { pattern: `${prefix}[hash]_[local]` },
      })
      const classes = Object.fromEntries(Object.entries(exports ?? {}).map(([name, value]) => [name, value.name]))
      const tag = `${id}/${basename(file)}`
      return [
        `const css = ${JSON.stringify(code.toString())};`,
        `const tag = ${JSON.stringify(tag)};`,
        'if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tag) + "]") === null) {',
        '  const style = document.createElement("style"); style.dataset.pluginCss = tag; style.textContent = css; document.head.append(style);',
        '}',
        `export default ${JSON.stringify(classes)};`,
      ].join('\n')
    },
  } as RolldownPlugin
}

/**
 * @param dir - the package directory.
 * @param entries - its Host and Client entry files, relative to it.
 * @returns the package's tsdown configs.
 */
export function pluginConfigs(dir: string, entries: { readonly host: string; readonly client: string }): UserConfig[] {
  const { name } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string }
  return [
    {
      cwd: dir, entry: { index: entries.host }, outDir: 'lib', format: 'esm', platform: 'node', target: 'node22',
      dts: false, clean: false, external: [/^@deepseek-ai\//u], outExtensions: () => ({ js: '.js' }),
    },
    {
      cwd: dir, entry: { client: entries.client }, outDir: 'lib', format: 'cjs', platform: 'browser', target: 'es2022',
      dts: false, clean: false, external: [LOADER_MODULES], plugins: [cssModules(name, dir)], outExtensions: () => ({ js: '.js' }),
      outputOptions: {
        banner: `window.__ModuleLoader__.load({\n\tid: ${JSON.stringify(name)},\n\tfactory: (require) => {\n\t\tvar module = { exports: {} };\n\t\tvar exports = module.exports;`,
        footer: '\t\treturn module.exports;\n\t}\n});',
      },
    },
  ]
}
