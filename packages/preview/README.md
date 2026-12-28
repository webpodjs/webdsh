# @webdsh/dsh-preview

Shows the workspace's web servers beside the conversation.

| Half | What it does |
|---|---|
| Host (`src/host`) | The `open_preview` tool (`{ port, path? }` or `{ url }`): waits until the port of the pod accepts connections, reads the HTTP status of the page without following redirects, and returns `{ url, port, statusCode }`, `url` being `http://localhost:<port><path>`. The pod's loopback is the Host process's own, so the tool connects to `127.0.0.1` itself. |
| Client (`src/client`) | A Browser tab that takes over the `browser` tab kind (`priority: 'extension'`), so chat links, the Browser guide entry and `open_preview` all open it. A loopback address (`localhost`, `*.localhost`, `127.0.0.0/8`, `[::1]`, `0.0.0.0`) is loaded from `pod.net.expose(port)` with its path, query and fragment, while the address bar and history keep the localhost address; other addresses load as they are, in the same sandboxed frame as the upstream Browser's. When `pod.net.expose` refuses the port, the tab says it cannot be previewed, with the refusal's message in that status's title. An empty tab lists the pod's listening ports (`pod.net.on('listen' \| 'close')`, inspector ports left out), each with a Preview button. The card of an `open_preview` call opens its address when the result arrives while the card is shown; a result read back from the Session log only offers the button. |

The Client half reaches the pod through the page's `globalThis.__WEBDSH__.pod` (`src/client/page-pod.ts`).

The package is a DSH bundle: its `cordis.patch.yml` inserts the row `webdsh-preview` (`@webdsh/dsh-preview`), so a profile lists the package in its `bundles`; where the package is not installed, DSH skips the bundle and reports it rather than failing to start.

## Limits

- `open_preview` waits at most 30 s for the port and 10 s for the page (`src/host/probe.ts`).
- A tab keeps its history while the page lives, not across reloads.
- History API and in-page navigation of the previewed page are not seen: the address bar shows the last address the tab was sent to.

## Build and test

```sh
npm install
npm run build       # lib/index.js (Host), lib/client.js (Client bundle)
npm test
npm run typecheck
```
