/** Copy of the editor tab. */

/** Chinese dictionary. */
export const zh = {
  'type.label': '编辑器',
  loading: '正在打开…',
  'load.failed': '无法打开这个文件',
  save: '保存',
  saving: '正在保存…',
  saved: '已保存',
  reload: '重新载入',
  'save.failed': '保存失败：{reason}',
  'changed.outside': '文件已在别处修改',
  'yaml.invalid': 'YAML 第 {line} 行有错误：{message}',
  'yaml.saveAnyway': '仍然保存',
  'open.noSession': '请先打开一个会话，再打开文件',
} as const

/** English dictionary with the same keys. */
export const en: Record<keyof typeof zh, string> = {
  'type.label': 'Editor',
  loading: 'Opening…',
  'load.failed': 'This file cannot be opened',
  save: 'Save',
  saving: 'Saving…',
  saved: 'Saved',
  reload: 'Reload',
  'save.failed': 'Not saved: {reason}',
  'changed.outside': 'The file was changed elsewhere',
  'yaml.invalid': 'YAML error on line {line}: {message}',
  'yaml.saveAnyway': 'Save anyway',
  'open.noSession': 'Open a session first, then open the file',
}

/** Dictionary key union. */
export type WebdshEditorKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The editor tab. */
    webdshEditor: WebdshEditorKey
  }
}
