/** Names of what an upload or an import writes into the pod. */

/**
 * The segments of a relative path from the user's machine (a ZIP entry, a picked folder's file), or undefined for one
 * that would leave the folder it is written into.
 * @param path - `/`- or `\\`-separated.
 * @returns its segments, without empty and `.` ones.
 */
export function safeSegments(path: string): string[] | undefined {
  const segments = path.replace(/\\/gu, '/').split('/').filter(s => s !== '' && s !== '.')
  if (path.startsWith('/') || /^[A-Za-z]:/u.test(path)) return undefined
  if (segments.length === 0 || segments.some(s => s === '..' || s.includes('\0'))) return undefined
  return segments
}

/**
 * A name that is not taken yet in a folder: the name itself, else `name-2.ext`, `name-3.ext`, ...
 * @param name - the wanted name.
 * @param taken - whether a name is taken.
 * @returns the first free one.
 */
export async function freeName(name: string, taken: (name: string) => Promise<boolean>): Promise<string> {
  if (!await taken(name)) return name
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!await taken(candidate)) return candidate
  }
}

/**
 * @param path - absolute, `/`-separated.
 * @returns its last segment, or `workspace` for the root.
 */
export function baseName(path: string): string {
  return path.replace(/\/+$/u, '').split('/').pop() || 'workspace'
}

/**
 * @param dir - absolute folder path.
 * @param name - a name or relative path in it.
 * @returns the joined path.
 */
export function joinPath(dir: string, name: string): string {
  return `${dir.replace(/\/+$/u, '')}/${name}`
}
