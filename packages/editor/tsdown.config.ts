import { pluginConfigs } from '../tsdown.plugin.ts'

// The Client bundle carries CodeMirror, and every page loads it at the Client's start: minified.
export default pluginConfigs(import.meta.dirname, { host: 'src/host/index.ts', client: 'src/client/index.ts' })
  .map(config => config.platform === 'browser' ? { ...config, minify: true } : config)
