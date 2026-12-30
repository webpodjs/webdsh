/** Copy of the transfer actions. */

/** Chinese dictionary. */
export const zh = {
  upload: '上传',
  'upload.files': '上传文件…',
  'upload.folder': '上传文件夹…',
  'upload.here': '上传文件到这里…',
  'upload.folderHere': '上传文件夹到这里…',
  uploading: '正在上传… {percent}%',
  uploaded: '已上传 {count} 个文件到 {name}',
  'uploaded.one': '已上传 1 个文件到 {name}',
  'upload.failed': '上传失败：{reason}',
  'download.folder': '下载为 ZIP',
  'download.large': '下载（大文件）',
  packing: '正在打包 {name}…',
  downloading: '正在下载 {name}',
  saved: '已保存 {name}',
  'save.ready': '{name} 已准备好',
  save: '保存',
  'download.skipped': '{name} 中略去了 {count} 个符号链接或特殊文件',
  'download.failed': '下载失败：{reason}',
  import: '导入工作区',
  'import.zip': '从 ZIP 文件导入…',
  'import.folder': '从文件夹导入…',
  'source.zip': '导入 ZIP 文件',
  'source.folder': '导入文件夹',
  'source.picking': '选择要导入的文件…',
  cancel: '取消',
  importing: '正在导入… {percent}%',
  'import.skipped': '导入时略去了 {count} 个条目：符号链接、加密或无法解压的文件',
  'import.notAdded': '文件已导入到 {path}，但未能添加为工作区',
  'import.failed': '导入失败：{reason}',
  export: '导出工作区为 ZIP',
} as const

/** English dictionary with the same keys. */
export const en: Record<keyof typeof zh, string> = {
  upload: 'Upload',
  'upload.files': 'Upload files…',
  'upload.folder': 'Upload a folder…',
  'upload.here': 'Upload files here…',
  'upload.folderHere': 'Upload a folder here…',
  uploading: 'Uploading… {percent}%',
  uploaded: 'Uploaded {count} files to {name}',
  'uploaded.one': 'Uploaded 1 file to {name}',
  'upload.failed': 'Could not upload: {reason}',
  'download.folder': 'Download as ZIP',
  'download.large': 'Download (large file)',
  packing: 'Packing {name}…',
  downloading: 'Downloading {name}',
  saved: 'Saved {name}',
  'save.ready': '{name} is ready',
  save: 'Save',
  'download.skipped': '{count} symbolic links or special files were left out of {name}',
  'download.failed': 'Could not download: {reason}',
  import: 'Import a workspace',
  'import.zip': 'From a ZIP file…',
  'import.folder': 'From a folder…',
  'source.zip': 'Import a ZIP file',
  'source.folder': 'Import a folder',
  'source.picking': 'Pick what to import…',
  cancel: 'Cancel',
  importing: 'Importing… {percent}%',
  'import.skipped': '{count} entries were left out: symbolic links, encrypted files or ones that could not be unpacked',
  'import.notAdded': 'The files are in {path}, but it could not be added as a workspace',
  'import.failed': 'Could not import: {reason}',
  export: 'Export the workspace as ZIP',
}

/** Dictionary key union. */
export type WebdshTransferKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Uploads, downloads, and a workspace's import and export. */
    webdshTransfer: WebdshTransferKey
  }
}
