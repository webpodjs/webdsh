/**
 * Host plugin: the `open_preview` tool. It waits for a server of the workspace to listen, reads the
 * status of the page and returns its address; the page's preview plugin opens the address in a
 * Browser tab when the result arrives.
 */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolvePreviewArgs } from './args.ts'
import { PREVIEW_PROBE_MS, PREVIEW_WAIT_MS, probeStatus, waitForPort } from './probe.ts'

export { PreviewPortTimeoutError, PreviewProbeError } from './probe.ts'
export { resolvePreviewArgs } from './args.ts'

/** Wire name of the tool; the page plugin keys its tool card on it. */
export const OPEN_PREVIEW_TOOL = 'open_preview'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webdsh-preview'

/** Required services. */
export const inject = ['tools']

/** Canonical result of one call. */
export interface OpenPreviewResult {
  /** `http://localhost:<port><path>`, as the preview tab shows it. */
  readonly url: string
  readonly port: number
  /** HTTP status of the page; a redirect is its own status. */
  readonly statusCode: number
}

/** Register `open_preview`. */
export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: OPEN_PREVIEW_TOOL,
    description: 'Open a web server running in the workspace in a preview tab beside the conversation, so the user sees it. '
      + 'Give the port (and optionally a path) or a localhost URL. Waits for the port to accept connections, then '
      + 'returns the address and the HTTP status of the page. Start the server in the background first.',
    parameters: {
      port: { type: 'integer', description: 'TCP port the server listens on, e.g. 5173.' },
      path: { type: 'string', description: 'Path and query to open with port, starting with /. Defaults to /.' },
      url: { type: 'string', description: 'A http://localhost:<port>/... URL instead of port and path.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          url: { type: 'string', required: true },
          port: { type: 'integer', required: true },
          statusCode: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: `Opened ${value.url} in the preview (HTTP ${value.statusCode}).` }],
      presentationMeta: (_args, value) => ({ url: value.url, port: value.port, statusCode: value.statusCode }),
    },
    timeoutMs: PREVIEW_WAIT_MS + PREVIEW_PROBE_MS + 5_000,
    isConcurrencySafe: () => true,
    async execute(args, exec): Promise<OpenPreviewResult> {
      const request = resolvePreviewArgs(args)
      await waitForPort(request.port, exec.signal)
      const statusCode = await probeStatus(request.url, exec.signal)
      return { url: request.url, port: request.port, statusCode }
    },
  }))
}
