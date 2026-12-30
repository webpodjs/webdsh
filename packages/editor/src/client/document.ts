/** What the editor knows of a file by its name, and the check before a save. */
import { yamlLanguage } from '@codemirror/lang-yaml'

/** The language a file is highlighted as. */
export type EditorLanguage = 'yaml' | 'json' | 'text'

/**
 * @param path - the file's path.
 * @returns its language, by extension.
 */
export function languageOf(path: string): EditorLanguage {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (name.endsWith('.yml') || name.endsWith('.yaml')) return 'yaml'
  if (name.endsWith('.json')) return 'json'
  return 'text'
}

/** A problem that a save asks about first. */
export interface DocumentProblem {
  /** 1-based. */
  readonly line: number
  readonly message: string
}

/**
 * The first syntax error of a YAML or JSON file, which a save asks about first: a broken settings document would keep
 * the Host from applying it.
 * @param language - the file's language.
 * @param text - its text.
 * @returns the first error, or undefined.
 */
export function firstProblem(language: EditorLanguage, text: string): DocumentProblem | undefined {
  if (language === 'yaml') {
    // (the highlighter's own parser: where it had to recover, the text is not YAML)
    let at: number | undefined
    yamlLanguage.parser.parse(text).iterate({
      enter: (node) => {
        if (at !== undefined) return false
        if (node.type.isError) at = node.from
        return undefined
      },
    })
    return at === undefined ? undefined : { line: text.slice(0, at).split('\n').length, message: 'not valid YAML here' }
  }
  if (language === 'json' && text.trim() !== '') {
    try {
      JSON.parse(text)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const at = /position (\d+)/u.exec(message)
      const line = at === null ? 1 : text.slice(0, Number(at[1])).split('\n').length
      return { line, message }
    }
  }
  return undefined
}

/** The tab's title: the file's name. */
export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

/** The directory a file is in. */
export function directoryOf(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash <= 0 ? '/' : path.slice(0, slash)
}
