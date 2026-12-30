/**
 * git's side of the sign-in, in the pod: a credential helper for https://github.com that asks the Host, over a unix
 * socket, for the signed-in account's token (which stays in the page's vault: the Host reads it for each request and
 * keeps none), and git's user.name and user.email from the account.
 *
 * What is on the pod's disk is no secret: the helper script (~/.webdsh/git-credential-github.mjs), the socket beside it,
 * and the global git config that names the helper. Every git of the pod reads that config, the one a WebCode attached
 * to the pod runs too.
 */
import { execFile } from 'node:child_process'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'

/** The helper's file name, and the socket's beside it. */
export const HELPER_FILE = 'git-credential-github.mjs'
export const SOCKET_FILE = 'github.sock'

/** The config key of the helper: for https://github.com only. */
export const HELPER_KEY = 'credential.https://github.com.helper'

/**
 * The helper: git runs it with `get`, `store` or `erase` and the request's fields on stdin. It sends them to the socket
 * beside it, and for `get` writes what the Host answered. Without an answer (no Host, not signed in) it writes nothing,
 * and git goes on to its other ways of asking (askpass, a prompt).
 */
export const HELPER_SOURCE = `#!/usr/bin/env node
// git's credential helper for https://github.com in WebDSH's pod: it asks WebDSH's Host, over the socket beside this
// file, for the token of the GitHub account signed in on the page. Written by @webdsh/dsh-github; holds no secret.
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const op = process.argv[2] ?? "";
let input = "";
for await (const chunk of process.stdin) input += chunk;
const fields = {};
for (const line of input.split("\\n")) {
  const eq = line.indexOf("=");
  if (eq > 0) fields[line.slice(0, eq)] = line.slice(eq + 1);
}
const answer = await new Promise((resolve) => {
  const socket = connect(join(dirname(fileURLToPath(import.meta.url)), "${SOCKET_FILE}"));
  let text = "";
  socket.setEncoding("utf8");
  socket.setTimeout(15000, () => { socket.destroy(); resolve({}); });
  socket.on("connect", () => socket.write(JSON.stringify({ op, fields }) + "\\n"));
  socket.on("data", (data) => { text += data; });
  socket.on("close", () => { try { resolve(JSON.parse(text)); } catch { resolve({}); } });
  socket.on("error", () => resolve({}));
});
if (op === "get" && typeof answer.username === "string" && typeof answer.password === "string") {
  process.stdout.write("username=" + answer.username + "\\npassword=" + answer.password + "\\n");
}
`

/** A request of the helper: its operation and git's fields (protocol, host, path, username, ...). */
export interface HelperRequest {
  readonly op: string
  readonly fields: Readonly<Record<string, string>>
}

/** What the Host answers a `get` with; empty for anything it does not answer. */
export interface HelperAnswer {
  readonly username?: string
  readonly password?: string
}

/** Whether a request is for https://github.com, the one host the helper answers. */
export function isGitHub(fields: Readonly<Record<string, string>>): boolean {
  return fields.protocol === 'https' && fields.host?.toLowerCase() === 'github.com'
}

/**
 * Serves the helper's requests on a unix socket, one JSON line each way per connection.
 * @param path - the socket's path; a file left there by an earlier Host is removed first.
 * @param answer - answers one request.
 * @returns the listening server.
 */
export async function serveHelper(path: string, answer: (request: HelperRequest) => Promise<HelperAnswer>): Promise<Server> {
  await unlink(path).catch(() => {})
  const server = createServer((socket: Socket) => {
    let text = ''
    socket.setEncoding('utf8')
    socket.setTimeout(20_000, () => socket.destroy())
    socket.on('error', () => {})
    socket.on('data', (data: string) => {
      text += data
      const end = text.indexOf('\n')
      if (end < 0) {
        if (text.length > 64 * 1024) socket.destroy()
        return
      }
      socket.removeAllListeners('data')
      let request: HelperRequest
      try {
        const parsed = JSON.parse(text.slice(0, end)) as { op?: unknown; fields?: unknown }
        const fields = typeof parsed.fields === 'object' && parsed.fields !== null ? parsed.fields as Record<string, string> : {}
        request = { op: typeof parsed.op === 'string' ? parsed.op : '', fields }
      } catch {
        socket.end('{}\n')
        return
      }
      answer(request).then(
        (result) => { socket.end(JSON.stringify(result) + '\n') },
        () => { socket.end('{}\n') },
      )
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(path, () => { server.off('error', reject); resolve() })
  })
  return server
}

/**
 * Writes the helper script into `dir`.
 * @param dir - its directory (made when missing).
 * @returns the helper's path.
 */
export async function installHelper(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true })
  const file = join(dir, HELPER_FILE)
  await writeFile(file, HELPER_SOURCE)
  return file
}

/** git's global config, through git itself. */
export interface GitConfig {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string): Promise<void>
  unset(key: string): Promise<void>
}

/**
 * The global config of the git on PATH.
 * @param env - git's environment (its HOME).
 * @returns the config.
 */
export function globalGitConfig(env: NodeJS.ProcessEnv = process.env): GitConfig {
  const git = (args: string[]) => new Promise<{ code: number; stdout: string }>((resolve, reject) => {
    execFile('git', ['config', '--global', ...args], { env, timeout: 30_000 }, (error, stdout) => {
      const code = error === null ? 0 : typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : -1
      if (code < 0) reject(error)
      else resolve({ code, stdout })
    })
  })
  return {
    async get(key) {
      const r = await git(['--get', key])
      return r.code === 0 ? r.stdout.replace(/\n$/u, '') : undefined
    },
    async set(key, value) {
      const r = await git([key, value])
      if (r.code !== 0) throw new Error(`git config --global ${key}: exit ${r.code}`)
    },
    async unset(key) {
      // (exit 5: it was not set)
      const r = await git(['--unset-all', key])
      if (r.code !== 0 && r.code !== 5) throw new Error(`git config --global --unset-all ${key}: exit ${r.code}`)
    },
  }
}

/** The helper's command in git's config: node runs it, so it needs no executable bit (the pod's files have none). */
export function helperCommand(helper: string): string {
  return '!node ' + JSON.stringify(helper)
}

/**
 * Names the helper for https://github.com, unless the config already does.
 * @param config - git's global config.
 * @param helper - the helper's path.
 */
export async function ensureHelper(config: GitConfig, helper: string): Promise<void> {
  const command = helperCommand(helper)
  if (await config.get(HELPER_KEY) !== command) await config.set(HELPER_KEY, command)
}

/** user.name and user.email. */
export interface Identity {
  readonly name: string
  readonly email: string
}

const KEYS = { name: 'user.name', email: 'user.email' } as const

/**
 * Sets user.name and user.email where they are not set, or are what an earlier sign-in set (`previous`): a value the
 * user set stays.
 * @param config - git's global config.
 * @param identity - the account's identity.
 * @param previous - what the sign-in set before, if anything.
 * @returns what this call leaves set by the sign-in: the fields it owns.
 */
export async function applyIdentity(config: GitConfig, identity: Identity, previous?: Partial<Identity>): Promise<Partial<Identity>> {
  const owned: { name?: string; email?: string } = {}
  for (const field of ['name', 'email'] as const) {
    const current = await config.get(KEYS[field])
    if (current === undefined || current === previous?.[field]) {
      if (current !== identity[field]) await config.set(KEYS[field], identity[field])
      owned[field] = identity[field]
    }
  }
  return owned
}

/**
 * Removes the user.name and user.email the sign-in set, where they are still its values.
 * @param config - git's global config.
 * @param owned - what the sign-in set.
 */
export async function clearIdentity(config: GitConfig, owned: Partial<Identity>): Promise<void> {
  for (const field of ['name', 'email'] as const) {
    const value = owned[field]
    if (value !== undefined && await config.get(KEYS[field]) === value) await config.unset(KEYS[field])
  }
}
