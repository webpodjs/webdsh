/** Copy of the Open in WebCode action. */

/** Chinese dictionary. */
export const zh = {
  shared: '在 WebCode 中打开',
  'shared.hint': '在 WebCode 中打开会话目录，用的是这个页面的 pod：文件是同一份，两边的修改彼此可见',
  'shared.failed': '无法在这个 pod 上打开 WebCode（{reason}），点击改为打开一份拷贝',
  'shared.closed': 'WebCode 的标签页在打开前被关闭了',
  'shared.declined': '在 WebCode 中取消了',
  'shared.refused': 'WebCode 不接受这个站点的 pod',
  'shared.timeout': 'WebCode 的标签页没有响应',
  open: '在 WebCode 中打开（拷贝）',
  'open.hint': '把会话目录拷贝一份到 WebCode 打开；在 WebCode 中的修改不会同步回来',
  'open.repo': '在 WebCode 中克隆这个仓库打开；在 WebCode 中的修改不会同步回来',
  preparing: '正在拷贝文件…',
  ready: '拷贝已准备好，点击在 WebCode 中打开',
  unavailable: '这个浏览器只能打开有远程仓库的目录',
  truncated: '文件过多或过大，拷贝时略去了 {count} 个文件',
  failed: '无法在 WebCode 中打开：{reason}',
} as const

/** English dictionary with the same keys. */
export const en: Record<keyof typeof zh, string> = {
  shared: 'Open in WebCode',
  'shared.hint': "Opens the Session folder in WebCode on this page's pod: the same files, so changes on either side show on the other",
  'shared.failed': 'Could not open WebCode on this pod ({reason}): click to open a copy instead',
  'shared.closed': "WebCode's tab was closed before it opened",
  'shared.declined': 'Cancelled in WebCode',
  'shared.refused': "WebCode does not take this site's pods",
  'shared.timeout': "WebCode's tab did not answer",
  open: 'Open a copy in WebCode',
  'open.hint': 'Opens a copy of the Session folder in WebCode; changes made there do not come back',
  'open.repo': 'Clones this repository in WebCode; changes made there do not come back',
  preparing: 'Copying files…',
  ready: 'The copy is ready: click to open it in WebCode',
  unavailable: 'In this browser only a folder with a remote repository can be opened',
  truncated: '{count} files were left out of the copy: too many or too large',
  failed: 'Could not open in WebCode: {reason}',
}

/** Dictionary key union. */
export type WebdshWebcodeKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The Open in WebCode Session action. */
    webdshWebcode: WebdshWebcodeKey
  }
}
