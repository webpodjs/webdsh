/** The editor itself: CodeMirror, in the page's colours, with Save on Mod-S. */
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { json } from '@codemirror/lang-json'
import { yaml } from '@codemirror/lang-yaml'
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, type Extension } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { EditorLanguage } from './document.ts'

/** The colours of the highlighted tokens, light and dark (GitHub's, as DeepSeek Harness's code viewer has them). */
function highlightStyle(dark: boolean): HighlightStyle {
  const c = dark
    ? { keyword: '#ff7b72', constant: '#79c0ff', string: '#a5d6ff', property: '#7ee787', comment: '#8b949e', invalid: '#ffa198' }
    : { keyword: '#cf222e', constant: '#0550ae', string: '#0a3069', property: '#116329', comment: '#6e7781', invalid: '#82071e' }
  return HighlightStyle.define([
    { tag: [tags.keyword, tags.operator, tags.modifier], color: c.keyword },
    { tag: [tags.number, tags.bool, tags.null, tags.atom], color: c.constant },
    { tag: [tags.string, tags.special(tags.string)], color: c.string },
    { tag: [tags.propertyName, tags.definition(tags.propertyName)], color: c.property },
    { tag: [tags.comment, tags.meta], color: c.comment },
    { tag: tags.invalid, color: c.invalid },
  ])
}

const theme = EditorView.theme({
  '&': { height: '100%', color: 'var(--dsw-alias-label-primary)', background: 'transparent', font: 'var(--dsw-font-markdown-code-block)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { font: 'inherit', overflow: 'auto' },
  '.cm-content': { padding: '8px 0', caretColor: 'var(--dsw-alias-label-primary)' },
  '.cm-cursor': { borderLeftColor: 'var(--dsw-alias-label-primary)' },
  '.cm-gutters': { background: 'transparent', border: 'none', color: 'var(--dsw-alias-label-tertiary)' },
  '.cm-activeLine, .cm-activeLineGutter': { background: 'var(--dsw-alias-interactive-bg-hover)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { background: 'var(--dsw-alias-bg-document-selection)' },
  '.cm-panels': { background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)' },
})

function languageExtension(language: EditorLanguage): Extension {
  return language === 'yaml' ? yaml() : language === 'json' ? json() : []
}

function colourExtension(dark: boolean): Extension {
  return [EditorView.darkTheme.of(dark), syntaxHighlighting(highlightStyle(dark))]
}

/** One mounted editor. */
export interface Editor {
  /** The text as it is now. */
  text(): string
  /** Replaces the text (a reload), the cursor kept where it can be; reported as no change. */
  replace(text: string): void
  /** Follows the page's colour scheme. */
  setDark(dark: boolean): void
  destroy(): void
}

/** What the editor tells its tab. */
export interface EditorEvents {
  /** The user changed the text. */
  readonly changed: (text: string) => void
  /** Mod-S. */
  readonly save: () => void
}

/**
 * Mounts an editor.
 * @param parent - its element.
 * @param options - the file's text and language, the colour scheme, and the editor's label.
 * @param events - what it reports.
 * @returns the editor.
 */
export function createEditor(parent: HTMLElement, options: { text: string; language: EditorLanguage; dark: boolean; label: string }, events: EditorEvents): Editor {
  const colours = new Compartment()
  let replacing = false
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.text,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(), indentOnInput(),
        bracketMatching(), search({ top: true }), highlightSelectionMatches(),
        keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { events.save(); return true } }, indentWithTab,
          ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        languageExtension(options.language), theme, colours.of(colourExtension(options.dark)),
        EditorView.contentAttributes.of({ 'aria-label': options.label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !replacing) events.changed(update.state.doc.toString())
        }),
      ],
    }),
  })
  return {
    text: () => view.state.doc.toString(),
    replace: (text) => {
      const head = Math.min(view.state.selection.main.head, text.length)
      replacing = true
      try {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: head } })
      } finally {
        replacing = false
      }
    },
    setDark: (dark) => { view.dispatch({ effects: colours.reconfigure(colourExtension(dark)) }) },
    destroy: () => { view.destroy() },
  }
}
