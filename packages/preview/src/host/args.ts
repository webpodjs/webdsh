/** Validation of `open_preview` arguments. */
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { loopbackUrl, parseLoopbackUrl } from '../address.ts'

/** Arguments as the model sends them. */
export interface OpenPreviewArgs {
  readonly url?: string
  readonly port?: number
  readonly path?: string
}

/** The resolved preview target. */
export interface PreviewRequest {
  readonly port: number
  /** `http://localhost:<port><path>`, the address the preview tab shows. */
  readonly url: string
}

/**
 * Resolve exactly one of `url` or `port` (with an optional `path`) to a pod port and its address.
 * @param args - validated by schema types only.
 * @returns the port and the address the tab shows.
 * @throws ToolArgsError for a missing, ambiguous, non-loopback or out-of-range target.
 */
export function resolvePreviewArgs(args: OpenPreviewArgs): PreviewRequest {
  if ((args.url === undefined) === (args.port === undefined)) throw new ToolArgsError(['give exactly one of url or port'])
  if (args.url !== undefined) {
    if (args.path !== undefined) throw new ToolArgsError(['path goes with port; put it in url instead'])
    const target = parseLoopbackUrl(args.url)
    if (target === undefined) throw new ToolArgsError([`${args.url} is not a localhost HTTP(S) URL; open_preview shows servers running in the workspace`])
    assertPort(target.port)
    return { port: target.port, url: loopbackUrl(target.port, target.rest) }
  }
  const port = args.port as number
  assertPort(port)
  const path = args.path ?? '/'
  if (!path.startsWith('/')) throw new ToolArgsError(['path must start with /'])
  return { port, url: loopbackUrl(port, path) }
}

function assertPort(port: number): void {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new ToolArgsError([`port ${port} is not a TCP port`])
}
