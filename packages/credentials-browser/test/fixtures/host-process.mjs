// A Host process started with an IPC channel: mounts the provider and runs the operations the parent sends.
import { Context } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import BrowserCredentialProvider from '../../lib/host.js'

const ctx = new Context()
ctx.plugin(BrowserCredentialProvider, { requestTimeoutMs: 5000, maxWriteAttempts: 4 })
await new Promise(resolve => setTimeout(resolve, 0))
const credentials = ctx.get('credentials')
const ref = credentialRef('DEEPSEEK_API_KEY')
const before = await credentials.resolve(ref)
await credentials.set(ref, 'sk-set-by-the-host-process')
const after = await credentials.resolve(ref)
process.send({ test: 'result', before: before?.value ?? null, after: after?.value ?? null })
process.disconnect()
