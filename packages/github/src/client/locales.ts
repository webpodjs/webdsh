/** Copy of the GitHub plugin's page half: the account card, the repository dialog and the workspace entries. */

/** Chinese dictionary. */
export const zh = {
  'section.intro': 'pod 中的 git 用这个账号推送和拉取仓库。',
  'account.signedOut': '未登录',
  'account.checking': '正在检查',
  'account.unavailable': '暂时无法读取账号',
  'account.offline': 'GitHub 暂时无法连接',
  'badge.signedIn': '已登录',
  'badge.rejected': '需要重新登录',
  'badge.connecting': '登录中',
  'action.signIn': '登录 GitHub',
  'action.copyOpen': '复制验证码并打开 GitHub',
  'action.copy': '复制',
  'action.copied': '已复制',
  'action.cancel': '取消',
  'action.switch': '切换账号',
  'action.signOut': '退出登录',
  'action.reconnect': '重新登录',
  'code.label': '验证码',
  'code.expires': '{time} 后过期',
  'code.expired': '验证码已过期',
  'signOut.title': '退出 GitHub 登录？',
  'signOut.body': 'pod 中的 git 将不再使用这个账号。',
  'repo.open': '打开 GitHub 仓库',
  'repo.title': '打开 GitHub 仓库',
  'repo.signInTitle': '先登录 GitHub',
  'repo.search': '搜索仓库，或粘贴仓库地址',
  'repo.loading': '正在读取仓库…',
  'repo.empty': '没有匹配的仓库',
  'repo.private': '私有',
  'repo.cloneUrl': '克隆 {name}',
  'repo.loadFailed': '无法读取仓库列表：{reason}',
  'repo.retry': '重试',
  'repo.cloning': '正在克隆 {name}…',
  'repo.cloneFailed': '克隆失败：{reason}',
  'repo.back': '返回',
  'repo.close': '关闭',
  'source.github': '从 GitHub 克隆',
}

/** Dictionary key union. */
export type WebdshGitHubKey = keyof typeof zh

/** English dictionary. */
export const en: Record<WebdshGitHubKey, string> = {
  'section.intro': "The pod's git pushes and pulls with this account.",
  'account.signedOut': 'Not signed in',
  'account.checking': 'Checking',
  'account.unavailable': 'The account cannot be read now',
  'account.offline': 'GitHub cannot be reached',
  'badge.signedIn': 'Signed in',
  'badge.rejected': 'Sign in again',
  'badge.connecting': 'Signing in',
  'action.signIn': 'Sign in to GitHub',
  'action.copyOpen': 'Copy code and open GitHub',
  'action.copy': 'Copy',
  'action.copied': 'Copied',
  'action.cancel': 'Cancel',
  'action.switch': 'Switch account',
  'action.signOut': 'Sign out',
  'action.reconnect': 'Sign in again',
  'code.label': 'Code',
  'code.expires': 'Expires in {time}',
  'code.expired': 'The code expired',
  'signOut.title': 'Sign out of GitHub?',
  'signOut.body': "The pod's git no longer uses this account.",
  'repo.open': 'Open a GitHub repository',
  'repo.title': 'Open a GitHub repository',
  'repo.signInTitle': 'Sign in to GitHub first',
  'repo.search': 'Search repositories, or paste an address',
  'repo.loading': 'Reading repositories…',
  'repo.empty': 'No matching repository',
  'repo.private': 'Private',
  'repo.cloneUrl': 'Clone {name}',
  'repo.loadFailed': 'The repositories could not be read: {reason}',
  'repo.retry': 'Try again',
  'repo.cloning': 'Cloning {name}…',
  'repo.cloneFailed': 'The clone failed: {reason}',
  'repo.back': 'Back',
  'repo.close': 'Close',
  'source.github': 'Clone from GitHub',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The GitHub account card, the repository dialog and the workspace entries. */
    webdshGitHub: WebdshGitHubKey
  }
}
