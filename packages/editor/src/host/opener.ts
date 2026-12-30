/**
 * xdg-open in the pod. DeepSeek Harness opens a file in "the system's text editor" with `xdg-open <path>` on Linux
 * (Settings' "Open settings file", for one), and a pod has no desktop: there was nothing to run. This module writes an
 * `xdg-open` of its own into a directory the Host puts first on its PATH, and serves its requests on a unix socket
 * beside it. A command of the agent's that runs `xdg-open` reaches it too.
 *
 * The command is a node script (WebPod's host exec runs a script whose shebang is node as a host process, and looks a
 * command up on PATH without an executable bit, which the pod's files do not keep). It hands the Host the path as
 * given and the directory it ran in, and exits with what the Host answered, with xdg-open's exit codes.
 */
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The command's directory below the Host's own (~/.webdsh), and its files. */
export const BIN_DIRECTORY = 'bin'
export const COMMAND_FILE = 'xdg-open'
export const MODULE_FILE = 'xdg-open.mjs'
/** The socket, in the Host's directory. */
export const SOCKET_FILE = 'editor.sock'

/** xdg-open's exit codes (its manual page). */
export const EXIT = { ok: 0, syntax: 1, missing: 2, unsupported: 3, failed: 4 } as const

/**
 * The command: a file whose shebang is node and which imports the module beside it (an import() works in a script
 * node reads as CommonJS and in one it reads as an ES module alike, whatever package.json is above it).
 */
export const COMMAND_SOURCE = `#!/usr/bin/env node
// xdg-open in WebDSH's pod: opens a file in WebDSH's editor (the right Sidebar). Written by @webdsh/dsh-editor.
import("./${MODULE_FILE}");
`

/** The module the command imports: it asks the Host over the socket, and exits with its answer. */
export const MODULE_SOURCE = `// xdg-open in WebDSH's pod: asks WebDSH's Host, over the socket of its directory, to open a file in WebDSH's
// editor. Written by @webdsh/dsh-editor.
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.length !== 1 || args[0] === "") {
  process.stderr.write("usage: xdg-open { file | URL }\\n");
  process.exit(${EXIT.syntax});
}
const socketPath = join(dirname(dirname(fileURLToPath(import.meta.url))), "${SOCKET_FILE}");
const answer = await new Promise((resolve) => {
  const socket = connect(socketPath);
  let text = "";
  socket.setEncoding("utf8");
  socket.setTimeout(15000, () => { socket.destroy(); resolve({ code: ${EXIT.failed}, error: "WebDSH did not answer" }); });
  socket.on("connect", () => socket.write(JSON.stringify({ target: args[0], cwd: process.cwd() }) + "\\n"));
  socket.on("data", (data) => { text += data; });
  socket.on("close", () => { try { resolve(JSON.parse(text)); } catch { resolve({ code: ${EXIT.failed}, error: "WebDSH did not answer" }); } });
  socket.on("error", () => resolve({ code: ${EXIT.unsupported}, error: "WebDSH is not running" }));
});
if (answer.error) process.stderr.write("xdg-open: " + answer.error + "\\n");
process.exit(typeof answer.code === "number" ? answer.code : ${EXIT.ok});
`

/** A request of the command: what it was given, and where it ran. */
export interface OpenRequest {
  readonly target: string
  readonly cwd: string
}

/** What the Host answers: nothing for an open, else xdg-open's exit code and why. */
export interface OpenAnswer {
  readonly code?: number
  readonly error?: string
}

/** Where a target is: the file to open, or why there is none. */
export type Resolved = { readonly path: string } | { readonly code: number; readonly error: string }

/**
 * Resolves what xdg-open was given to a file of the pod: a path (relative to the directory the command ran in) or a
 * file: URL. Other URLs and anything but a regular file are not opened.
 * @param target - the command's argument.
 * @param cwd - the directory it ran in.
 * @returns the file's absolute path, or xdg-open's exit code and the reason.
 */
export async function resolveTarget(target: string, cwd: string): Promise<Resolved> {
  let path: string
  if (/^file:/iu.test(target)) {
    try {
      path = fileURLToPath(target)
    } catch {
      return { code: EXIT.syntax, error: 'not a file URL: ' + target }
    }
  } else if (/^[a-z][a-z0-9+.-]*:/iu.test(target)) {
    return { code: EXIT.unsupported, error: 'only files can be opened here: ' + target }
  } else {
    path = isAbsolute(target) ? resolve(target) : resolve(cwd, target)
  }
  let kind: 'file' | 'directory' | 'other'
  try {
    const st = await stat(path)
    kind = st.isFile() ? 'file' : st.isDirectory() ? 'directory' : 'other'
  } catch {
    return { code: EXIT.missing, error: 'no such file: ' + path }
  }
  if (kind !== 'file') return { code: EXIT.failed, error: (kind === 'directory' ? 'a folder' : 'not a regular file') + ' cannot be opened in the editor: ' + path }
  return { path }
}

/**
 * Writes the command into `dir`/bin.
 * @param dir - the Host's directory (made when missing).
 * @returns the command's directory, for PATH.
 */
export async function installCommand(dir: string): Promise<string> {
  const bin = join(dir, BIN_DIRECTORY)
  await mkdir(bin, { recursive: true })
  await writeFile(join(bin, MODULE_FILE), MODULE_SOURCE)
  await writeFile(join(bin, COMMAND_FILE), COMMAND_SOURCE, { mode: 0o755 })
  return bin
}

/**
 * PATH with `dir` first, once.
 * @param path - PATH as it is.
 * @param dir - the directory to put first.
 * @returns the new PATH.
 */
export function withFirst(path: string | undefined, dir: string): string {
  return [dir, ...(path ?? '').split(':').filter(p => p !== '' && p !== dir)].join(':')
}

/**
 * Serves the command's requests on a unix socket, one JSON line each way per connection.
 * @param path - the socket's path; a file left there by an earlier Host is removed first.
 * @param answer - answers one request.
 * @returns the listening server.
 */
export async function serveOpener(path: string, answer: (request: OpenRequest) => Promise<OpenAnswer>): Promise<Server> {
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
      let request: OpenRequest
      try {
        const parsed = JSON.parse(text.slice(0, end)) as { target?: unknown; cwd?: unknown }
        if (typeof parsed.target !== 'string' || typeof parsed.cwd !== 'string') throw new TypeError('bad request')
        request = { target: parsed.target, cwd: parsed.cwd }
      } catch {
        socket.end(JSON.stringify({ code: EXIT.syntax, error: 'bad request' }) + '\n')
        return
      }
      answer(request).then(
        (result) => { socket.end(JSON.stringify(result) + '\n') },
        (error: unknown) => { socket.end(JSON.stringify({ code: EXIT.failed, error: error instanceof Error ? error.message : String(error) }) + '\n') },
      )
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(path, () => { server.off('error', reject); resolve() })
  })
  return server
}
