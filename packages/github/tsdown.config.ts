import { pluginConfigs } from '../tsdown.plugin.ts'

export default pluginConfigs(import.meta.dirname, { host: 'src/host/index.ts', client: 'src/client/index.ts' })
