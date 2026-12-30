import type { UserConfig } from 'tsdown'

// A Host half only: no Client bundle.
export default {
  cwd: import.meta.dirname, entry: { index: 'src/index.ts' }, outDir: 'lib', format: 'esm', platform: 'node', target: 'node22',
  dts: false, clean: false, external: [/^@deepseek-ai\//u], outExtensions: () => ({ js: '.js' }),
} satisfies UserConfig
