/**
 * The GitHub account as DSH's connector account registry shows it (the Plugins page, the Settings page of this
 * package): its view, and the page's operations, one at a time: check, connect (GitHub's device code flow) and
 * disconnect. The token is a credentials record (the page's vault, through credentials-browser); this module keeps it
 * in memory only while an operation uses it.
 */
import { randomUUID } from 'node:crypto'
import type {
  ConnectorAccountSource, ConnectorAccountView, ConnectorOperationId, ConnectorOperationResult,
} from '@deepseek-ai/dsh-client-ui-connector-account/types'
import {
  DeviceFlowError, fetchUser, gitIdentity, pollAccessToken, requestDeviceCode, TokenRejectedError, type DeviceCode,
  type GitHubUser,
} from './github.ts'
import type { Identity } from './git.ts'

/** The page's operations. */
export type GitHubOperationKind = 'check' | 'connect' | 'disconnect'

/** The steps of an operation that runs. */
export type GitHubOperationPhase = 'checking' | 'requesting' | 'waiting-user' | 'saving' | 'signing-out'

/** Why an operation failed, for the section's text. */
export type GitHubFailure = 'network' | 'denied' | 'expired' | 'not-configured' | 'storage' | 'unknown'

/** The account as the section shows it; never the token. */
export type GitHubAccount =
  | { readonly state: 'unknown' }
  | { readonly state: 'signed-out' }
  | { readonly state: 'signed-in'; readonly login: string; readonly name?: string; readonly verified: boolean }
  | { readonly state: 'rejected'; readonly login: string }

/** The account view, with the code the user types while the connect operation waits for them. */
export type GitHubAccountView = ConnectorAccountView<GitHubAccount & { readonly code?: string }, GitHubOperationKind, GitHubOperationPhase, GitHubFailure>

/** What the vault keeps: the token and the account it belongs to, and the git identity the sign-in set. */
export interface StoredAccount {
  readonly token: string
  readonly scopes: readonly string[]
  readonly user: GitHubUser
  readonly git?: Partial<Identity>
}

/** Where the account is kept (the credentials record), read for each use. */
export interface AccountStore {
  read(): Promise<StoredAccount | undefined>
  write(account: StoredAccount | undefined): Promise<void>
}

/** What the account does to git when it signs in and out. */
export interface GitSync {
  /** Sets the identity where it is the sign-in's to set; returns the fields the sign-in owns. */
  signedIn(identity: Identity, previous: Partial<Identity> | undefined): Promise<Partial<Identity>>
  signedOut(owned: Partial<Identity> | undefined): Promise<void>
}

/** The source's dependencies. */
export interface GitHubAccountOptions {
  readonly store: AccountStore
  readonly git: GitSync
  /** The device flow proxy's base (the site's /_auth/github). */
  readonly endpoint: string
  readonly fetch?: typeof fetch
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  readonly log?: (message: string, error?: unknown) => void
}

interface Running {
  readonly id: ConnectorOperationId
  readonly kind: GitHubOperationKind
  phase: GitHubOperationPhase
  readonly abort: AbortController
  code?: DeviceCode
}

function classify(error: unknown): GitHubFailure {
  if (error instanceof DeviceFlowError) {
    if (error.code === 'access_denied') return 'denied'
    if (error.code === 'expired_token') return 'expired'
    if (error.code === 'not_configured' || error.code === 'http_503') return 'not-configured'
    if (error.code.startsWith('http_') || error.code === 'bad_response') return 'network'
    return 'unknown'
  }
  if (error instanceof TypeError) return 'network'
  return 'unknown'
}

function sameIdentity(a: Partial<Identity> | undefined, b: Partial<Identity> | undefined): boolean {
  return a?.name === b?.name && a?.email === b?.email
}

/** The account source the registry shows. */
export class GitHubAccountSource implements ConnectorAccountSource<GitHubAccountView> {
  private account: GitHubAccount = { state: 'unknown' }
  private running: Running | undefined
  private result: ConnectorOperationResult<GitHubOperationKind, GitHubFailure> | undefined
  private readonly listeners = new Set<() => void>()
  private disposed = false
  /** Whether git's identity was brought up to date with the account since the Host started. */
  private gitSynced = false

  constructor(private readonly options: GitHubAccountOptions) {}

  snapshot(): GitHubAccountView {
    const running = this.running
    const code = running?.phase === 'waiting-user' ? running.code : undefined
    return {
      account: code === undefined ? this.account : { ...this.account, code: code.userCode },
      ...running === undefined ? {} : {
        operation: {
          id: running.id, kind: running.kind, phase: running.phase, cancellable: running.kind === 'connect' && running.phase !== 'saving',
          ...code === undefined ? {} : { authorizationUrl: code.verificationUri },
        },
      },
      ...this.result === undefined ? {} : { result: this.result },
    }
  }

  observe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  refresh(): void {
    if (this.running === undefined && !this.disposed) void this.start('check')
  }

  start(kind: GitHubOperationKind): ConnectorOperationId {
    if (this.disposed) throw new Error('webdsh-github: disposed')
    if (this.running !== undefined) {
      // A check asked for while another operation runs is that operation.
      if (kind === 'check') return this.running.id
      throw new Error('webdsh-github: another account operation is running')
    }
    const running: Running = { id: randomUUID() as ConnectorOperationId, kind, phase: kind === 'disconnect' ? 'signing-out' : kind === 'connect' ? 'requesting' : 'checking', abort: new AbortController() }
    this.running = running
    this.result = undefined
    this.changed()
    const work = kind === 'connect' ? this.connect(running) : kind === 'disconnect' ? this.disconnect() : this.check(running.abort.signal)
    void work.then(
      () => { this.finish(running, { id: running.id, kind, outcome: 'succeeded' }) },
      (error: unknown) => {
        if (running.abort.signal.aborted) {
          this.finish(running, { id: running.id, kind, outcome: 'cancelled' })
          return
        }
        this.options.log?.(`${kind} failed`, error)
        this.finish(running, { id: running.id, kind, outcome: 'failed', failure: classify(error) })
      },
    )
    return running.id
  }

  async cancel(id: ConnectorOperationId): Promise<void> {
    const running = this.running
    if (running?.id !== id || running.kind !== 'connect' || running.phase === 'saving') return
    running.abort.abort(new Error('cancelled'))
  }

  /** Stops the running operation; the source does nothing more. */
  dispose(): void {
    this.disposed = true
    this.running?.abort.abort(new Error('disposed'))
    this.listeners.clear()
  }

  /** The account changed outside this source (another tab's Host wrote the record): check it again. */
  storeChanged(): void {
    this.refresh()
  }

  private finish(running: Running, result: ConnectorOperationResult<GitHubOperationKind, GitHubFailure>): void {
    if (this.running !== running) return
    this.running = undefined
    // A check that succeeded leaves no result to show; the account says it all.
    this.result = running.kind === 'check' && result.outcome === 'succeeded' ? undefined : result
    this.changed()
  }

  private stage(phase: GitHubOperationPhase): void {
    if (this.running === undefined) return
    this.running.phase = phase
    this.changed()
  }

  private publish(account: GitHubAccount): void {
    this.account = account
    this.changed()
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener()
  }

  private async check(signal: AbortSignal): Promise<void> {
    const stored = await this.options.store.read()
    if (stored === undefined) {
      this.publish({ state: 'signed-out' })
      return
    }
    const name = stored.user.name
    try {
      const user = await fetchUser(stored.token, { ...this.options.fetch === undefined ? {} : { fetch: this.options.fetch }, signal })
      this.publish({ state: 'signed-in', login: user.login, ...user.name === undefined ? {} : { name: user.name }, verified: true })
      const changed = user.login !== stored.user.login || user.name !== stored.user.name || user.email !== stored.user.email
      if (changed || !this.gitSynced) {
        const git = await this.options.git.signedIn(gitIdentity(user), stored.git)
        this.gitSynced = true
        if (changed || !sameIdentity(git, stored.git)) await this.options.store.write({ ...stored, user, git })
      }
    } catch (error) {
      if (error instanceof TokenRejectedError) {
        this.publish({ state: 'rejected', login: stored.user.login })
        return
      }
      // Offline, or GitHub did not answer: the account is the one kept, not checked.
      this.publish({ state: 'signed-in', login: stored.user.login, ...name === undefined ? {} : { name }, verified: false })
      this.options.log?.('the account could not be checked', error)
    }
  }

  private async connect(running: Running): Promise<void> {
    const flow = {
      endpoint: this.options.endpoint, signal: running.abort.signal,
      ...this.options.fetch === undefined ? {} : { fetch: this.options.fetch },
    }
    const code = await requestDeviceCode(flow)
    running.code = code
    this.stage('waiting-user')
    const { token, scopes } = await pollAccessToken(code, { ...flow, ...this.options.sleep === undefined ? {} : { sleep: this.options.sleep } })
    this.stage('saving')
    const user = await fetchUser(token, flow)
    const previous = await this.options.store.read()
    // (a sign-in of another account takes over what the earlier one set)
    const git = await this.options.git.signedIn(gitIdentity(user), previous?.git)
    await this.options.store.write({ token, scopes, user, git })
    this.gitSynced = true
    this.publish({ state: 'signed-in', login: user.login, ...user.name === undefined ? {} : { name: user.name }, verified: true })
  }

  private async disconnect(): Promise<void> {
    const stored = await this.options.store.read()
    await this.options.store.write(undefined)
    this.publish({ state: 'signed-out' })
    await this.options.git.signedOut(stored?.git)
  }

  /**
   * The credentials git asks for, for https://github.com.
   * @returns the login and token, or undefined while signed out.
   */
  async credentials(): Promise<{ readonly username: string; readonly password: string } | undefined> {
    const stored = await this.options.store.read()
    return stored === undefined ? undefined : { username: stored.user.login, password: stored.token }
  }

  /** git said GitHub refused the credentials it was given: check the account. */
  rejectedByGit(): void {
    this.refresh()
  }
}
