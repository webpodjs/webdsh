/**
 * The GitHub account as the page shows it: the Host's connector account registry (`remote.connectorAccounts`), whose
 * entry for this plugin's account the Host half presents (src/host/present.ts), read as the states the account card
 * draws, and the operations the card starts there.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {
  ConnectorAccountDisplay, ConnectorAccountEntry, ConnectorAccountsView, ConnectorOperationId,
} from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** The account's key in the registry (the Host half's). */
export const ACCOUNT_KEY = 'webdsh-github'

/**
 * How long GitHub's device codes last: GitHub gives every code 900 s. The registry does not pass the code's
 * `expires_in` on, so the card counts down from when it first shows the code.
 */
export const CODE_LIFETIME_MS = 900_000

/** What the account card shows. Texts the Host words come as the Host's `LocalizedText`. */
export type AccountModel =
  /** No word from the Host: its stream is down, or it has no such account. */
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'signed-out'; readonly failure?: LocalizedText }
  /** An operation runs that the user waits for: asking GitHub for a code, finishing the sign-in, signing out. */
  | { readonly kind: 'busy'; readonly status: LocalizedText; readonly operation?: ConnectorOperationId; readonly cancellable: boolean }
  /** The sign-in waits for the user to enter `code` at `url`. */
  | { readonly kind: 'waiting'; readonly code: string; readonly url: string; readonly operation: ConnectorOperationId }
  | { readonly kind: 'signed-in'; readonly status: LocalizedText; readonly failure?: LocalizedText }
  | { readonly kind: 'rejected'; readonly status: LocalizedText; readonly failure?: LocalizedText }

const GITHUB_DEVICE_PAGE = 'https://github.com/login/device'

/** A text the Host words, in English (or as it is when it has one language). */
export function plainText(text: LocalizedText): string {
  return typeof text === 'string' ? text : text.en ?? Object.values(text)[0] ?? ''
}

function hasCommand(display: ConnectorAccountDisplay, kind: 'cancel' | 'open'): boolean {
  return display.buttons.some(button => button.command.kind === kind)
}

function startsDisconnect(display: ConnectorAccountDisplay): boolean {
  return display.buttons.some(button => button.command.kind === 'start' && button.command.operation === 'disconnect')
}

/**
 * The card's state for the registry's entry of the account.
 * @param entry - the entry, or undefined while the Host lists none.
 * @param linked - whether the stream of the registry holds.
 * @returns what the card shows.
 */
export function accountModel(entry: ConnectorAccountEntry | undefined, linked: boolean): AccountModel {
  if (entry === undefined || !linked) return { kind: 'unavailable' }
  const { display, operation } = entry
  const failure = display.failure === undefined ? {} : { failure: display.failure.text }
  switch (display.phase) {
    case 'checking':
      return { kind: 'checking' }
    case 'connecting': {
      // (the Host half words the code alone as the detail while the sign-in waits for the user: present.ts)
      const code = display.detail === undefined ? undefined : plainText(display.detail)
      if (code !== undefined && operation !== undefined && hasCommand(display, 'open')) {
        return { kind: 'waiting', code, url: operation.authorizationUrl ?? GITHUB_DEVICE_PAGE, operation: operation.id }
      }
      return {
        kind: 'busy', status: display.status, cancellable: hasCommand(display, 'cancel'),
        ...operation === undefined ? {} : { operation: operation.id },
      }
    }
    case 'connected':
      return { kind: 'signed-in', status: display.status, ...failure }
    case 'disconnected':
      // (a rejected account offers to sign out; a signed-out one has nothing to sign out of)
      return startsDisconnect(display) ? { kind: 'rejected', status: display.status, ...failure } : { kind: 'signed-out', ...failure }
    case 'unavailable':
      return { kind: 'unavailable' }
  }
}

/** What the page's account store holds. */
export interface AccountState {
  readonly model: AccountModel
  /** When the card first showed the current code, for its count-down. */
  readonly codeShownAt?: number
}

/** The registry's Remote, as far as the card uses it. */
export interface AccountsRemote {
  watch(signal: AbortSignal): unknown
  start(key: string, operation: string): Promise<ConnectorOperationId>
  cancel(key: string, id: ConnectorOperationId): Promise<void>
}

interface StreamItem<T> { readonly value: T; accept(): void }
interface RemoteStream<T> extends AsyncIterable<StreamItem<T>> { dispose(): Promise<void> }

/** The parts of the page's Remote client the store uses (`ctx.remote`, which dsh-api-remotes mounts). */
export interface AccountsRemoteClient {
  readonly connectorAccounts: AccountsRemote
  $stream<T>(options: {
    readonly name: string
    readonly open: (signal: AbortSignal) => unknown
    readonly ended: () => Error
    readonly carrierFailed: () => void
  }): RemoteStream<T>
}

/** The page's one view of the account, which every card on the page reads. */
export class AccountStore {
  private state: AccountState = { model: { kind: 'unavailable' } }
  private readonly listeners = new Set<() => void>()
  private readonly stream: RemoteStream<ConnectorAccountsView>
  private readonly observing: Promise<void>
  private disposed = false

  constructor(private readonly remote: AccountsRemoteClient, private readonly now: () => number = Date.now) {
    this.stream = remote.$stream<ConnectorAccountsView>({
      name: 'GitHub account', open: signal => remote.connectorAccounts.watch(signal),
      ended: () => new Error('GitHub account stream ended'),
      carrierFailed: () => { this.show(undefined, false) },
    })
    this.observing = this.observe()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  readonly getSnapshot = (): AccountState => this.state

  /** Starts an operation of the account: `connect` (sign in, or in again as another account) or `disconnect`. */
  async start(operation: 'connect' | 'disconnect'): Promise<void> {
    await this.remote.connectorAccounts.start(ACCOUNT_KEY, operation)
  }

  /** Cancels the sign-in that runs. */
  async cancel(): Promise<void> {
    const { model } = this.state
    const id = model.kind === 'waiting' || model.kind === 'busy' ? model.operation : undefined
    if (id !== undefined) await this.remote.connectorAccounts.cancel(ACCOUNT_KEY, id)
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.listeners.clear()
    await this.stream.dispose()
    await this.observing
  }

  private async observe(): Promise<void> {
    try {
      for await (const item of this.stream) {
        if (this.disposed) return
        this.show(item.value.accounts.find(entry => entry.key === ACCOUNT_KEY), true)
        item.accept()
      }
    } catch {
      // A Host without the registry, or a stream that failed for good: the card says the account cannot be read.
      if (!this.disposed) this.show(undefined, false)
    }
  }

  private show(entry: ConnectorAccountEntry | undefined, linked: boolean): void {
    const model = accountModel(entry, linked)
    const previous = this.state
    const sameCode = model.kind === 'waiting' && previous.model.kind === 'waiting' && previous.model.code === model.code
    const codeShownAt = model.kind !== 'waiting' ? undefined : sameCode ? previous.codeShownAt : this.now()
    this.state = { model, ...codeShownAt === undefined ? {} : { codeShownAt } }
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * The page's account store, on the Remote of a plugin's context.
 * @param ctx - the Client plugin's context, with `remote:connectorAccounts` injected.
 * @returns the store; dispose it with the plugin.
 */
export function accountStore(ctx: Context): AccountStore {
  return new AccountStore((ctx as unknown as { remote: AccountsRemoteClient }).remote)
}
