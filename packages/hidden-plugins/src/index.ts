/**
 * Host plugin: official DeepSeek Harness bundles that cannot work in WebDSH stay off its Plugins page. DeepSeek
 * Harness offers some official bundles for installation on request (its on-demand catalog: the Codex and Claude Code
 * subagents, which run those programs on the Host's machine, with their own sign-in and settings there); in a browser
 * pod they have neither. Their names are left out of the plugin manager's listing, which the Plugins page and the
 * plugin recommendations read, and an installation of one is refused.
 */
import type { Context } from '@deepseek-ai/cordis'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-hidden-plugins'

/** Required services. */
export const inject = ['pluginManager']

/** The bundles left out by default: DeepSeek Harness's Codex and Claude Code subagents. */
export const HIDDEN_BUNDLES: readonly string[] = Object.freeze(['@deepseek-ai/dsh-subagent-codex', '@deepseek-ai/dsh-subagent-claude-code'])

/** Plugin config. */
export interface Config {
  /** Package names left out of the Plugins page. */
  hidden?: readonly string[]
}

/** What this plugin uses of the plugin manager. */
export interface PluginManagerLike {
  listBundles(options?: { names?: readonly string[] }): Promise<readonly { readonly name: string }[]>
  installBundle(spec: string, ...rest: unknown[]): Promise<unknown>
}

/**
 * The package a spec names (`name`, `name@version`, `@scope/name@range`, `npm:` aliases taken as they are).
 * @param spec - an installation spec.
 * @returns the package name, or the spec where it names none.
 */
export function specName(spec: string): string {
  const s = spec.trim()
  const at = s.startsWith('@') ? s.indexOf('@', 1) : s.indexOf('@')
  return at > 0 ? s.slice(0, at) : s
}

/**
 * Wraps the plugin manager's listing and installation: the hidden bundles are not listed, and not installed.
 * @param manager - the plugin manager service.
 * @param hidden - the package names.
 * @returns the function that puts the manager's own methods back.
 */
export function hideBundles(manager: PluginManagerLike, hidden: ReadonlySet<string>): () => void {
  const listBundles = manager.listBundles
  const installBundle = manager.installBundle
  manager.listBundles = async function (this: PluginManagerLike, ...args) {
    return (await listBundles.apply(manager, args)).filter(bundle => !hidden.has(bundle.name))
  }
  manager.installBundle = async function (this: PluginManagerLike, spec, ...rest) {
    if (hidden.has(specName(spec))) throw new Error(specName(spec) + ' cannot run in WebDSH: its Plugins page leaves it out')
    return installBundle.call(manager, spec, ...rest)
  }
  return () => {
    manager.listBundles = listBundles
    manager.installBundle = installBundle
  }
}

/** Hide the bundles while this plugin runs. */
export function apply(ctx: Context, config: Config = {}): void {
  const manager = (ctx as unknown as { pluginManager: PluginManagerLike }).pluginManager
  const restore = hideBundles(manager, new Set(config.hidden ?? HIDDEN_BUNDLES))
  ctx.effect(() => restore, 'webdsh-hidden-plugins: plugin manager')
}
