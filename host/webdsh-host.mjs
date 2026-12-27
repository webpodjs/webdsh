// The Host launcher: DeepSeek Harness's Host plugin tree as a host process of WebDSH's pod, as the desktop app's Host
// process starts it (its apps/desktop-host): the profile booted with its web application listening on the pod's
// loopback. In the Host tree at its root (pack/pack.mjs), beside node_modules; the page starts it (web/src/host.ts).
//
//   node webdsh-host.mjs [--profile web] [--port 7860]
//
// Once the web application listens it writes one line to stdout: "\x1eWEBDSH-READY " and JSON { port, url, injections }:
// the port, the launch URL (signing in with it gives the session cookie) and the webserver's index injections, which
// the page applies before the Client boots. A failure to start: "\x1eWEBDSH-FATAL " and JSON { message }, exit code 1.
import { parseArgs } from 'node:util'
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot'
import { runProfile } from '@deepseek-ai/dsh/profile-boot'

const READY_MARK = '\x1eWEBDSH-READY '
const FATAL_MARK = '\x1eWEBDSH-FATAL '

async function main() {
  const { values } = parseArgs({ options: { profile: { type: 'string', default: 'web' }, port: { type: 'string', default: '7860' } } })
  const { ctx } = await runProfile({
    environment: loadLayeredEnv('dsh'),
    profile: values.profile,
    patchFiles: [],
    args: ['--no-open', '--host', '127.0.0.1', '--port', values.port],
  })
  const url = ctx.connection.authenticatedUrl(ctx.webServer.protocol + '//127.0.0.1:' + String(ctx.webServer.port))
  process.stdout.write(READY_MARK + JSON.stringify({ port: ctx.webServer.port, url, injections: ctx.webServer.collectIndexInjections() }) + '\n')
}

main().catch((error) => {
  console.error(error)
  process.stdout.write(FATAL_MARK + JSON.stringify({ message: error instanceof Error ? error.message : String(error) }) + '\n')
  process.exitCode = 1
})
