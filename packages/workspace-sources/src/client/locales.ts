/** Copy of the new Session's Add workspace. */

/** Chinese dictionary. */
export const zh = {
  title: '添加工作区',
  browse: '选择 pod 中的文件夹',
  close: '关闭',
}

/** Dictionary key union. */
export type WebdshWorkspaceSourcesKey = keyof typeof zh

/** English dictionary. */
export const en: Record<WebdshWorkspaceSourcesKey, string> = {
  title: 'Add a workspace',
  browse: 'Choose a folder of the pod',
  close: 'Close',
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The new Session's Add workspace. */
    webdshWorkspaceSources: WebdshWorkspaceSourcesKey
  }
}
