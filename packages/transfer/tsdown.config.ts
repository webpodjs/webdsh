import { pluginConfigs } from '../tsdown.plugin.ts'

export default pluginConfigs(import.meta.dirname, { host: 'src/index.ts', client: 'src/client/index.ts' })
