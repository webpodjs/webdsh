// The Host launcher: DeepSeek Harness's Host plugin tree as a host process of WebDSH's pod, as the desktop app's Host
// process starts it (its apps/desktop-host): the profile booted with its web application listening on the pod's
// loopback. In the Host tree at its root (pack/pack.mjs), beside node_modules; the page starts it (web/src/host.ts).
//
//   node webdsh-host.mjs [--profile web] [--port 7860]
//
// Once the web application listens it writes one line to stdout: "\x1eWEBDSH-READY " and JSON { port, url, injections }
// or { port, url, injectionsPath }: the port, the launch URL (signing in with it gives the session cookie) and the
// webserver's index injections, which the page applies before the Client boots. DSH 0.4 renders them for the Peer a
// request speaks for, so there the launcher serves them at injectionsPath, for the signed-in page to ask for; DSH 0.2
// has one table, which the line carries. A failure to start: "\x1eWEBDSH-FATAL " and JSON { message }, exit code 1.
import { parseArgs } from 'node:util'
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot'
import { runProfile } from '@deepseek-ai/dsh/profile-boot'

const READY_MARK = '\x1eWEBDSH-READY '
const FATAL_MARK = '\x1eWEBDSH-FATAL '
/** The Host's route for the index injections of the Peer that asks (DSH 0.4). */
const INJECTIONS_PATH = '/webdsh/index-injections'

async function main() {
  const { values } = parseArgs({ options: { profile: { type: 'string', default: 'web' }, port: { type: 'string', default: '7860' } } })
  const { ctx } = await runProfile({
    environment: loadLayeredEnv('dsh'),
    profile: values.profile,
    patchFiles: [],
    args: ['--no-open', '--host', '127.0.0.1', '--port', values.port],
  })
  const { webServer } = ctx
  const origin = webServer.protocol + '//127.0.0.1:' + String(webServer.port)
  let ready
  if (typeof ctx.connection?.authenticatedUrl === 'function') {
    // DSH 0.2: the Host Connection signs the launch URL; one injection table for every page.
    ready = { port: webServer.port, url: ctx.connection.authenticatedUrl(origin), injections: webServer.collectIndexInjections() }
  } else {
    // DSH 0.4: the entry URLs the web application announces (host-authentication-token's has the launch token).
    const entries = []
    ctx.emit(webServer, 'webserver/entry-url', origin, entries)
    const entry = entries.find((e) => e.open) ?? entries[0]
    if (!entry) throw new Error('the Host announced no entry URL')
    webServer.register({
      kind: 'exact',
      path: INJECTIONS_PATH,
      auth: 'required',
      resource: async (request, peer) => Response.json(webServer.collectIndexInjections(peer), { headers: { 'cache-control': 'no-store' } }),
    })
    ready = { port: webServer.port, url: entry.url, injectionsPath: INJECTIONS_PATH }
  }
  process.stdout.write(READY_MARK + JSON.stringify(ready) + '\n')
}

main().catch((error) => {
  console.error(error)
  process.stdout.write(FATAL_MARK + JSON.stringify({ message: error instanceof Error ? error.message : String(error) }) + '\n')
  process.exitCode = 1
})
