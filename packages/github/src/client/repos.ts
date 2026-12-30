/**
 * GitHub repositories for a new workspace: the account's list (GitHub's REST API, from the page with the account's
 * token), an address the user pasted, and the clone into a new folder of the pod's `/workspace` (git in the pod, as a
 * host process: its credentials come from the plugin's helper, its requests go through the site's proxy).
 */

/** Where a cloned repository's folder is made: the pod's persistent workspace. */
export const CLONE_ROOT = '/workspace'

const API = 'https://api.github.com'
/** Pages of 100 read at most: the 300 repositories the account pushed to last. */
const MAX_PAGES = 3

/** One repository of the account's list. */
export interface GitHubRepo {
  /** `owner/name` */
  readonly fullName: string
  readonly name: string
  readonly private: boolean
  readonly cloneUrl: string
  readonly description?: string
}

/** A repository the user named: its clone URL, the folder name it gets, and what the dialog calls it. */
export interface RepoTarget {
  readonly url: string
  readonly name: string
  readonly label: string
}

const SEGMENT = /^[A-Za-z0-9_.-]+$/u

function trimGit(name: string): string {
  return name.endsWith('.git') ? name.slice(0, -4) : name
}

/**
 * The repository an input names: `owner/repo`, a github.com address (of the repository or a page of it), an SSH
 * address of github.com, or the HTTPS address of another git server.
 * @param input - what the user typed or pasted.
 * @returns the repository, or undefined when the input names none.
 */
export function parseRepoInput(input: string): RepoTarget | undefined {
  const text = input.trim()
  const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/u.exec(text)
  const ssh = /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/u.exec(text)
  const pair = short ?? ssh
  if (pair !== null) return github(pair[1]!, trimGit(pair[2]!))
  if (!URL.canParse(text)) return undefined
  const url = new URL(text)
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined
  const parts = url.pathname.split('/').filter(Boolean)
  if ((url.hostname === 'github.com' || url.hostname === 'www.github.com') && parts.length >= 2) {
    return github(parts[0]!, trimGit(parts[1]!))
  }
  const last = parts.at(-1)
  if (last === undefined) return undefined
  const name = trimGit(last)
  if (!SEGMENT.test(name) || name === '.' || name === '..') return undefined
  url.hash = ''
  url.search = ''
  return { url: url.href, name, label: url.host + url.pathname }
}

function github(owner: string, repo: string): RepoTarget | undefined {
  if (!SEGMENT.test(owner) || !SEGMENT.test(repo) || repo === '.' || repo === '..') return undefined
  return { url: `https://github.com/${owner}/${repo}.git`, name: repo, label: `${owner}/${repo}` }
}

/**
 * The repositories of the account: its own, its collaborations and its organizations', the most recently pushed first.
 * @param token - the account's token.
 * @param signal - aborts the requests.
 * @param fetcher - `fetch`, for tests.
 * @returns up to 300 repositories.
 */
export async function listRepos(token: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<GitHubRepo[]> {
  const repos: GitHubRepo[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${API}/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member&page=${page}`
    const response = await fetcher(url, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      ...signal === undefined ? {} : { signal },
    })
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    const body = await response.json() as unknown
    if (!Array.isArray(body)) throw new Error('GitHub answered no list')
    for (const item of body as Record<string, unknown>[]) {
      if (typeof item.full_name !== 'string' || typeof item.name !== 'string' || typeof item.clone_url !== 'string') continue
      repos.push({
        fullName: item.full_name, name: item.name, private: item.private === true, cloneUrl: item.clone_url,
        ...typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {},
      })
    }
    if (body.length < 100) break
  }
  return repos
}

/**
 * The repositories a query matches: those whose `owner/name` has it, ignoring case.
 * @param repos - the account's repositories.
 * @param query - the search box's text.
 * @returns the matches, in the list's order.
 */
export function filterRepos(repos: readonly GitHubRepo[], query: string): readonly GitHubRepo[] {
  const q = query.trim().toLowerCase()
  return q === '' ? repos : repos.filter(repo => repo.fullName.toLowerCase().includes(q))
}

/** What the clone needs of the pod (WebPod's `Pod`). */
export interface ClonePod {
  spawn(command: string, args: string[], options: { cwd: string; env: Record<string, string> }): {
    readonly stderr: ReadableStream<Uint8Array>
    readonly exit: Promise<{ readonly code: number | null }>
    kill(signal?: 'SIGTERM' | 'SIGKILL'): Promise<void>
  }
  readonly fs: {
    stat(path: string): Promise<unknown>
    rm(path: string, options: { recursive: boolean; force: boolean }): Promise<void>
  }
}

/**
 * A folder of {@link CLONE_ROOT} for a repository that no file has: its name, or `name-2`, `name-3` and so on.
 * @param pod - the pod.
 * @param name - the repository's name.
 * @returns the folder's path.
 */
export async function freeFolder(pod: Pick<ClonePod, 'fs'>, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const path = `${CLONE_ROOT}/${n === 1 ? name : `${name}-${n}`}`
    try {
      await pod.fs.stat(path)
    } catch (error) {
      if ((error as { code?: unknown }).code === 'ENOENT') return path
      throw error
    }
  }
}

/** A clone that failed: git's last lines. */
export class CloneError extends Error {
  override name = 'CloneError'
}

/** Lines git writes as it goes (\r between the steps of one line, as on a terminal). */
function lines(text: string): string[] {
  return text.split(/[\r\n]+/u).map(line => line.trim()).filter(Boolean)
}

/**
 * Clones a repository into a folder of the pod. A clone that fails or is aborted leaves no folder.
 * @param pod - the pod.
 * @param url - the repository's address.
 * @param folder - the new folder (absolute).
 * @param options - `progress`: each line git writes; `signal`: stops the clone.
 */
export async function cloneRepository(
  pod: ClonePod, url: string, folder: string,
  options: { readonly progress?: (line: string) => void; readonly signal?: AbortSignal } = {},
): Promise<void> {
  const { progress, signal } = options
  signal?.throwIfAborted()
  // (HOME: git's global config, which names the GitHub plugin's credential helper)
  const proc = pod.spawn('git', ['clone', '--progress', '--', url, folder], { cwd: CLONE_ROOT, env: { HOME: '/root' } })
  const stop = (): void => { void proc.kill('SIGTERM').catch(() => {}) }
  signal?.addEventListener('abort', stop, { once: true })
  const tail: string[] = []
  const read = (async () => {
    const decoder = new TextDecoder()
    const reader = proc.stderr.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      for (const line of lines(decoder.decode(value, { stream: true }))) {
        progress?.(line)
        tail.push(line)
        if (tail.length > 8) tail.shift()
      }
    }
  })()
  try {
    const [{ code }] = await Promise.all([proc.exit, read.catch(() => {})])
    signal?.throwIfAborted()
    if (code !== 0) {
      const said = tail.filter(line => /^(fatal|error|remote):/u.test(line))
      throw new CloneError((said.length > 0 ? said : tail.slice(-1)).join('\n') || `git exited with ${String(code)}`)
    }
  } catch (error) {
    await pod.fs.rm(folder, { recursive: true, force: true }).catch(() => {})
    throw error
  } finally {
    signal?.removeEventListener('abort', stop)
  }
}
