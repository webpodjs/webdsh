# @webdsh/dsh-credentials-browser

A DeepSeek Harness credentials provider (`ctx.credentials`) for a Host that runs inside a browser pod. Values stay in the page:

- **Vault** (`./page`, `Vault`): the app origin's IndexedDB. Each value is encrypted with AES-GCM (additional data: its store and name) under a 256-bit key generated in the page and stored as a non-extractable `CryptoKey`. Where the browser cannot store a `CryptoKey` (`DataCloneError`, as WebKit without a system key store), the vault keeps the key in memory for the page's life and warns; a value sealed under a key that is no longer there reads as not set. Nothing is written to OPFS, the pod's file system or a process environment, so the model's shell commands cannot read a key. Tabs share the vault and learn of each other's changes over a `BroadcastChannel`.
- **Host provider** (`.`, default export): each operation asks the page over the Host process's IPC channel (`process.send` / `process.on('message')`). A value is held in Host memory only for the operation that resolved it. Record writes are read-modify-write with a version check in the vault, so concurrent writers (another tab's Host) never lose an update. The provider fails at load in a process without an IPC channel.
- **Bridge** (`./page`, `serveCredentials`): answers one Host process's requests from the vault and forwards changes made elsewhere (the sign-in panel, other tabs) as `credentials/reference-updated` and `credentials/record-updated`.
- **API key sign-in** (`./page`, `mountApiKeyLogin`, `checkApiKey`): a panel that needs no Host. It checks a key with `GET https://api.deepseek.com/models` (free), tells a rejected key (401/403) from a network or server failure, offers to save without checking in the latter cases, and stores the key as `DEEPSEEK_API_KEY`, the reference the DeepSeek routes read. DeepSeek Harness's own Models page writes the same vault through the provider.

## Wiring

```ts
import { mountApiKeyLogin, serveCredentials, Vault } from '@webdsh/dsh-credentials-browser/page'

const vault = await Vault.open()
mountApiKeyLogin(document.querySelector('#sign-in')!, { vault })
const host = pod.spawn('node', [dshBin, '--profile', 'webdsh', '--no-open', '--port', String(port)], { ipc: true, cwd })
const stop = serveCredentials(vault, host.ipc)
host.exit.finally(stop)
```

`host.ipc` is the IPC channel of a host process started with `ipc: true` (WebPod SDK); any object with `send(message)` and `on('message', listener)` returning an unsubscribe function works, such as an adapter over a Node `ChildProcess`.

Composition row (the webdsh bundle inserts it and disables `credentials`):

```yaml
- id: credentials-browser
  name: '@webdsh/dsh-credentials-browser'
  config:
    requestTimeoutMs: 10000   # how long one operation waits for the page
    maxWriteAttempts: 8       # conditional record writes before a modify gives up
```

## Messages

[`src/protocol.ts`](src/protocol.ts) defines them. Every message carries `"webdsh.credentials": 1`, so other users of the same IPC channel are unaffected, and absence is `null` on the wire because the channel may serialize as JSON.

## Limits

- The Host can read every stored value: it runs the harness with full trust, as on a desktop. The vault keeps values away from the pod's file system and from other processes, not from the Host.
- Clearing the site's data deletes the key and with it every stored value.
- Requests made while the page is frozen (a background tab on Safari) wait until it runs again, up to `requestTimeoutMs`.

## Tests

`npm test` covers the vault (fake IndexedDB), the provider and bridge over the process message events, a real `fork()` round trip against the built `lib/`, the API key check and the panel (happy-dom).
