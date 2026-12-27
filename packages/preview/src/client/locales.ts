/** Copy of the preview Browser tab, the ports list and the open_preview card. */

/** Chinese dictionary. */
export const zh = {
  'type.label': '浏览器',
  'guide.title': '浏览器',
  'guide.description': '浏览网页，预览工作区里运行的服务',
  'address.placeholder': '输入网址或 localhost:端口',
  back: '后退',
  forward: '前进',
  reload: '刷新',
  go: '前往',
  external: '在新标签页中打开',
  start: '输入网址，或选择下面正在监听的端口',
  loading: '正在加载…',
  'ports.title': '工作区中正在监听的端口',
  'ports.empty': '还没有服务在监听端口。在终端里启动开发服务器后会显示在这里。',
  'ports.open': '预览',
  'ports.runner.host': '主机进程',
  'ports.runner.guest': 'Linux 进程',
  'error.empty': '请输入网址',
  'error.invalid': '网址无效',
  'error.protocol': '只能打开 http 或 https 网址',
  'error.credentials': '网址中不能包含用户名或密码',
  'error.application-origin': '不能在浏览器标签中打开本应用',
  'load.failed': '无法预览这个端口',
  'card.title': '打开预览',
  'card.open': '打开',
  'card.status': 'HTTP {status}',
} as const

/** English dictionary with the same keys. */
export const en: Record<keyof typeof zh, string> = {
  'type.label': 'Browser',
  'guide.title': 'Browser',
  'guide.description': 'Browse the web and preview servers running in the workspace',
  'address.placeholder': 'Enter a URL or localhost:port',
  back: 'Back',
  forward: 'Forward',
  reload: 'Reload',
  go: 'Go',
  external: 'Open in a new tab',
  start: 'Enter a URL, or pick a listening port below',
  loading: 'Loading…',
  'ports.title': 'Ports listening in the workspace',
  'ports.empty': 'No server is listening yet. Start a dev server in a terminal and it shows up here.',
  'ports.open': 'Preview',
  'ports.runner.host': 'Host process',
  'ports.runner.guest': 'Linux process',
  'error.empty': 'Enter a URL',
  'error.invalid': 'This URL is not valid',
  'error.protocol': 'Only http and https URLs can be opened',
  'error.credentials': 'A URL with a user name or password cannot be opened',
  'error.application-origin': 'This application cannot be opened in a Browser tab',
  'load.failed': 'This port cannot be previewed',
  'card.title': 'Open preview',
  'card.open': 'Open',
  'card.status': 'HTTP {status}',
}

/** Dictionary key union. */
export type WebdshPreviewKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Preview Browser tab, listening ports and the open_preview card. */
    webdshPreview: WebdshPreviewKey
  }
}
