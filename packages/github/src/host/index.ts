/**
 * Host plugin: GitHub sign-in for the pod. The account shows in DSH's connector account registry (the Plugins page, and
 * this package's Settings page, its Client half), signs in with GitHub's device code flow, and is kept in the page's
 * vault as a credentials record. git in the pod gets its credentials for https://github.com from a helper that asks
 * this plugin, and its user.name and user.email from the account.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Server } from 'node:net'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account'
import { parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials'
import { GitHubAccountSource, type AccountStore, type GitSync, type StoredAccount } from './account.ts'
import {
  applyIdentity, clearIdentity, ensureHelper, globalGitConfig, installHelper, isGitHub, serveHelper, SOCKET_FILE, type GitConfig,
} from './git.ts'
import { copy, present, text } from './present.ts'

export { GitHubAccountSource } from './account.ts'
export * from './git.ts'
export * from './github.ts'
export { present } from './present.ts'

/** Cordis plugin name used by loader diagnostics; the scope of its credentials record. */
export const name = 'webdsh-github'

/** The package whose Plugins page carries the account. */
export const PACKAGE_NAME = '@webdsh/dsh-github'

/** The account's key in the registry. */
export const ACCOUNT_KEY = 'webdsh-github'

/** The credentials record of the account. */
export const RECORD_KEY = 'webdsh-github/account'

/** Required services. */
export const inject = ['credentials']

/** Plugin config. */
export interface Config {
  /** The device code flow's proxy; empty: the page's site's /_auth/github (WEBDSH_ORIGIN, which the page sets). */
  authEndpoint: string
  /** Where the git helper and its socket go; empty: ~/.webdsh. */
  helperDirectory: string
  /** Whether git gets the account's credentials and identity. */
  git: boolean
}

export const Config: z<Config> = z.object({
  authEndpoint: z.string().default(''),
  helperDirectory: z.string().default(''),
  git: z.boolean().default(true),
})

/** The site WebDSH's page is served from, when the page does not say. */
const DEFAULT_ORIGIN = 'https://dsh.webpod.top'

/** The device flow's proxy for a config and the Host's environment. */
export function authEndpoint(config: Pick<Config, 'authEndpoint'>, env: NodeJS.ProcessEnv = process.env): string {
  if (config.authEndpoint) return config.authEndpoint
  return (env.WEBDSH_ORIGIN || DEFAULT_ORIGIN).replace(/\/+$/u, '') + '/_auth/github'
}

function isStored(value: unknown): value is StoredAccount {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Partial<StoredAccount>
  return typeof v.token === 'string' && v.token.length > 0 && typeof v.user?.login === 'string' && typeof v.user.id === 'number'
}

/** The account in the credentials record. */
function recordStore(ctx: Context, key: CredentialKey): AccountStore {
  return {
    async read() {
      const record = await ctx.credentials.readRecord(key)
      return record?.kind === 'grant' && isStored(record.payload) ? record.payload : undefined
    },
    async write(account) {
      if (account === undefined) await ctx.credentials.deleteRecord(key)
      else await ctx.credentials.modifyRecord(key, async () => ({ kind: 'grant', payload: account }))
    },
  }
}

/** git's identity, in its global config; failures are logged, not the sign-in's. */
function gitSync(config: GitConfig | undefined, log: (message: string, error?: unknown) => void): GitSync {
  return {
    async signedIn(identity, previous) {
      if (config === undefined) return previous ?? {}
      try {
        return await applyIdentity(config, identity, previous)
      } catch (error) {
        log('git: user.name and user.email were not set', error)
        return previous ?? {}
      }
    },
    async signedOut(owned) {
      if (config === undefined || owned === undefined) return
      try {
        await clearIdentity(config, owned)
      } catch (error) {
        log('git: user.name and user.email were not removed', error)
      }
    },
  }
}

/** Registers the account and serves git's helper. */
export function apply(ctx: Context, config: Config): void {
  const logger = ctx.logger(name)
  const log = (message: string, error?: unknown): void => {
    // (an error's message only: a response body could carry what it should not)
    logger.warn(error === undefined ? message : `${message}: ${error instanceof Error ? error.name + ': ' + error.message : String(error)}`)
  }
  const key = parseCredentialKey(RECORD_KEY)
  const git = config.git ? globalGitConfig() : undefined
  const source = new GitHubAccountSource({ store: recordStore(ctx, key), git: gitSync(git, log), endpoint: authEndpoint(config), log })
  ctx.effect(() => () => { source.dispose() }, 'webdsh-github: account')
  ctx.effect(() => ctx.on('credentials/record-updated', (updated) => { if (updated === key) source.storeChanged() }), 'webdsh-github: record')

  ctx.inject(['connectorAccounts'], (scope) => {
    scope.effect(() => scope.connectorAccounts.register({
      key: ACCOUNT_KEY, packageName: PACKAGE_NAME, source, copy: copy(),
      operations: [{ kind: 'check' }, { kind: 'connect', notice: text('notice.connected') }, { kind: 'disconnect', notice: text('notice.signedOut') }],
      present,
    }), 'webdsh-github: Plugins page account')
  })

  if (git === undefined) return
  const dir = config.helperDirectory || join(homedir(), '.webdsh')
  let server: Server | undefined
  let stopped = false
  ctx.effect(() => () => {
    stopped = true
    server?.close()
  }, 'webdsh-github: git helper')
  void (async () => {
    const helper = await installHelper(dir)
    const listening = await serveHelper(join(dir, SOCKET_FILE), async ({ op, fields }) => {
      if (!isGitHub(fields)) return {}
      if (op === 'get') return await source.credentials() ?? {}
      if (op === 'erase') source.rejectedByGit()
      return {}
    })
    if (stopped) listening.close()
    else server = listening
    await ensureHelper(git, helper)
  })().catch((error: unknown) => { log('git: the credential helper is not set up', error) })
}
