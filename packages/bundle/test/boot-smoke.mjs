// Boots the webdsh profile of an installed DeepSeek Harness as a child process with an IPC channel, serves its
// credential requests from a vault in this process, and reports the operations the Host asked for.
//
//   node test/boot-smoke.mjs <dsh install dir> <harness home> [seconds]
//
// The install dir is a directory whose node_modules holds @deepseek-ai/dsh, this bundle and the credentials package;
// the harness home must hold profiles/webdsh/package.json (a copy of profile.json).
import 'fake-indexeddb/auto'
import { fork } from 'node:child_process'
import { join } from 'node:path'
import { createRequire } from 'node:module'

const [install, home, seconds = '20'] = process.argv.slice(2)
if (install === undefined || home === undefined) {
  console.error('usage: node test/boot-smoke.mjs <dsh install dir> <harness home> [seconds]')
  process.exit(2)
}
const require = createRequire(join(install, 'package.json'))
const { serveCredentials, Vault } = await import(require.resolve('@webpodjs/webdsh-credentials-browser/page'))
const bin = join(install, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')

const vault = await Vault.open({ database: 'boot-smoke' })
const child = fork(bin, ['--profile', 'webdsh', '--no-open', '--port', '0'], {
  cwd: home, env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
})
const operations = []
const stop = serveCredentials(vault, {
  send: (message) => { if (child.connected) child.send(message) },
  on: (_event, listener) => {
    const record = (message) => {
      if (message?.type === 'request') operations.push(message.op)
      listener(message)
    }
    child.on('message', record)
    return () => { child.off('message', record) }
  },
})
let output = ''
child.stdout.on('data', (chunk) => { output += chunk })
child.stderr.on('data', (chunk) => { output += chunk })
const exited = new Promise(resolve => child.on('exit', resolve))
const result = await Promise.race([exited.then(code => ({ code })), new Promise(resolve => setTimeout(resolve, Number(seconds) * 1000))])
stop()
child.kill('SIGTERM')
const listening = /dsh web: http:\/\/127\.0\.0\.1:\d+\//u.test(output)
console.log(output.trim())
console.log(`operations: ${operations.join(', ') || '(none)'}`)
if (result !== undefined || !listening || operations.length === 0) {
  console.error('boot smoke failed: the Host did not start serving with the browser credentials provider')
  process.exit(1)
}
console.log('boot smoke passed')
process.exit(0)
