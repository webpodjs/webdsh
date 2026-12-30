/** What the account section shows, in the languages WebDSH's plugins ship (Chinese and English). */
import type { ConnectorAccountButton, ConnectorAccountCopy, ConnectorAccountDisplay } from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type { GitHubAccountView, GitHubFailure } from './account.ts'

const zh = {
  title: 'GitHub',
  hint: '登录后，pod 中的 git 用这个 GitHub 账号推送和拉取 github.com 上的仓库，提交使用账号的名字和邮箱；在 WebCode 中打开这个 pod 时也一样。令牌只保存在这个页面里，不写入 pod 的文件。',
  'activation.title': '登录 GitHub',
  'activation.body': '登录 GitHub 后，pod 中的 git 可以推送和拉取你的仓库。',
  connect: '登录 GitHub',
  'status.checking': '正在检查',
  'status.signed-out': '未登录',
  'status.signed-in': '已登录为 {login}',
  'status.offline': '已登录为 {login}（暂时无法连接 GitHub 确认）',
  'status.rejected': 'GitHub 不再接受 {login} 的授权',
  'status.requesting': '正在向 GitHub 请求验证码',
  'status.waiting-user': '请在 GitHub 上输入验证码 {code}',
  'status.saving': '正在完成登录',
  'status.signing-out': '正在退出登录',
  'detail.waiting-user': '在打开的 GitHub 页面（github.com/login/device）输入验证码 {code} 并授权。页面没有打开的话，点击“打开 GitHub”。',
  'detail.signed-in': 'git 推送和拉取 github.com 时使用这个账号。',
  'detail.rejected': '授权已被撤销或已过期，请重新登录。',
  'action.open': '打开 GitHub',
  'action.cancel': '取消',
  'action.signOut': '退出登录',
  'action.reconnect': '重新登录',
  'action.switch': '切换账号',
  'signOut.title': '退出 GitHub 登录？',
  'signOut.body': '这个页面会删除保存的令牌，pod 中的 git 不再使用这个账号。GitHub 上的授权仍然保留，可以在 GitHub 的设置（Applications）中撤销。',
  'badge.signed-in': '已登录',
  'badge.signed-out': '未登录',
  'badge.connecting': '登录中',
  'badge.rejected': '需要重新登录',
  'notice.connected': '已登录 GitHub',
  'notice.signedOut': '已退出 GitHub 登录',
  'failure.network': '无法连接 GitHub，请稍后重试。',
  'failure.denied': '授权被拒绝。',
  'failure.expired': '验证码已过期，请重新登录。',
  'failure.not-configured': '这个站点没有配置 GitHub 登录。',
  'failure.storage': '无法保存登录信息。',
  'failure.unknown': '登录没有完成，请重试。',
}

/** Every key of the account's text. */
export type GitHubTextKey = keyof typeof zh

const en: Record<GitHubTextKey, string> = {
  title: 'GitHub',
  hint: "Signed in, the pod's git pushes to and pulls from repositories on github.com with this GitHub account, and commits with the account's name and email; so does WebCode opened on this pod. The token is kept in this page only, never in the pod's files.",
  'activation.title': 'Sign in to GitHub',
  'activation.body': "Sign in to GitHub so that the pod's git can push to and pull from your repositories.",
  connect: 'Sign in to GitHub',
  'status.checking': 'Checking',
  'status.signed-out': 'Not signed in',
  'status.signed-in': 'Signed in as {login}',
  'status.offline': 'Signed in as {login} (GitHub cannot be reached to check it now)',
  'status.rejected': 'GitHub no longer accepts the authorization of {login}',
  'status.requesting': 'Asking GitHub for a code',
  'status.waiting-user': 'Enter the code {code} on GitHub',
  'status.saving': 'Finishing the sign-in',
  'status.signing-out': 'Signing out',
  'detail.waiting-user': 'On the GitHub page that opened (github.com/login/device), enter the code {code} and authorize. If no page opened, click Open GitHub.',
  'detail.signed-in': 'git uses this account to push to and pull from github.com.',
  'detail.rejected': 'The authorization was revoked or has expired. Sign in again.',
  'action.open': 'Open GitHub',
  'action.cancel': 'Cancel',
  'action.signOut': 'Sign out',
  'action.reconnect': 'Sign in again',
  'action.switch': 'Switch account',
  'signOut.title': 'Sign out of GitHub?',
  'signOut.body': "This page deletes the token it keeps, and the pod's git no longer uses the account. The authorization stays on GitHub; revoke it in GitHub's settings (Applications).",
  'badge.signed-in': 'Signed in',
  'badge.signed-out': 'Not signed in',
  'badge.connecting': 'Signing in',
  'badge.rejected': 'Sign in again',
  'notice.connected': 'Signed in to GitHub',
  'notice.signedOut': 'Signed out of GitHub',
  'failure.network': 'GitHub cannot be reached. Try again later.',
  'failure.denied': 'The authorization was denied.',
  'failure.expired': 'The code expired. Sign in again.',
  'failure.not-configured': 'GitHub sign-in is not configured on this site.',
  'failure.storage': 'The sign-in could not be saved.',
  'failure.unknown': 'The sign-in did not complete. Try again.',
}

/**
 * One key in every language, with its {placeholders} filled.
 * @param key - the key.
 * @param params - the placeholders' values.
 * @returns the text each browser shows in its language.
 */
export function text(key: GitHubTextKey, params: Readonly<Record<string, string>> = {}): { readonly en: string; readonly zh: string } {
  const fill = (s: string) => s.replace(/\{(\w+)\}/gu, (all, name: string) => params[name] ?? all)
  return { en: fill(en[key]), zh: fill(zh[key]) }
}

/** The section's fixed text. */
export function copy(): ConnectorAccountCopy {
  return { title: text('title'), hint: text('hint'), activation: { title: text('activation.title'), body: text('activation.body'), connect: text('connect') } }
}

const CONNECT = { kind: 'start', operation: 'connect' } as const
const CANCEL: ConnectorAccountButton = { label: text('action.cancel'), command: { kind: 'cancel' }, variant: 'ghost' }

function failure(kind: GitHubFailure | undefined): Pick<ConnectorAccountDisplay, 'failure'> {
  return kind === undefined ? {} : { failure: { text: text(`failure.${kind}`) } }
}

/**
 * The section for one view of the account.
 * @param view - the account, the operation that runs, the last result.
 * @returns what the section shows.
 */
export function present(view: GitHubAccountView): ConnectorAccountDisplay {
  const { account, operation, result } = view
  const failed = result?.outcome === 'failed' ? failure(result.failure ?? 'unknown') : {}
  if (operation !== undefined && operation.kind !== 'check') {
    if (operation.phase === 'waiting-user' && account.code !== undefined) {
      const code = account.code
      return {
        phase: 'connecting', status: text('status.waiting-user', { code }), badge: text('badge.connecting'),
        detail: text('detail.waiting-user', { code }), notes: [],
        buttons: [{ label: text('action.open'), command: { kind: 'open' }, variant: 'primary' }, CANCEL],
      }
    }
    const phase = operation.phase === 'waiting-user' ? 'requesting' : operation.phase
    return {
      phase: 'connecting', status: text(`status.${phase}`), badge: text('badge.connecting'), notes: [],
      buttons: operation.cancellable ? [CANCEL] : [],
    }
  }
  switch (account.state) {
    case 'unknown':
      return { phase: 'checking', status: text('status.checking'), buttons: [], notes: [] }
    case 'signed-out':
      return {
        phase: 'disconnected', status: text('status.signed-out'), badge: text('badge.signed-out'),
        buttons: [{ label: text('connect'), command: CONNECT, variant: 'primary' }], connect: CONNECT, notes: [], ...failed,
      }
    case 'rejected':
      return {
        phase: 'disconnected', status: text('status.rejected', { login: account.login }), badge: text('badge.rejected'),
        detail: text('detail.rejected'), connect: CONNECT, notes: [], ...failed,
        buttons: [
          { label: text('action.reconnect'), command: CONNECT, variant: 'primary' },
          { label: text('action.signOut'), command: { kind: 'start', operation: 'disconnect' }, variant: 'ghost' },
        ],
      }
    case 'signed-in': {
      const signOut = text('action.signOut')
      return {
        phase: 'connected', status: text(account.verified ? 'status.signed-in' : 'status.offline', { login: account.login }),
        badge: text('badge.signed-in'), detail: text('detail.signed-in'), notes: [], ...failed,
        buttons: [
          { label: text('action.switch'), command: CONNECT },
          { label: signOut, command: { kind: 'start', operation: 'disconnect' }, confirm: { title: text('signOut.title'), body: text('signOut.body'), label: signOut } },
        ],
      }
    }
  }
}
