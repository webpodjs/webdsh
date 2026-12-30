/** Open in WebCode on the page's pod: what its failures leave (OpenInWebCode.tsx). */

/**
 * What a failure to open WebCode on the pod leaves, by the SDK's error code: the user's own doing (`ECANCELED`: the
 * tab was closed before it attached; `EPERM`: they chose Cancel in WebCode) leaves the action as it is, to try again;
 * anything else (`EACCES`: WebCode's deployment does not take this page's pods; `ETIMEDOUT`: its tab did not answer;
 * `ENOSYS`: an older WebCode) has it open a copy next. `key`: the copy's words for it, else the error's message.
 */
export function shareFailure(error: unknown): { readonly again: boolean; readonly key?: 'shared.closed' | 'shared.declined' | 'shared.refused' | 'shared.timeout' } {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  if (code === 'ECANCELED') return { again: true, key: 'shared.closed' }
  if (code === 'EPERM') return { again: true, key: 'shared.declined' }
  if (code === 'EACCES') return { again: false, key: 'shared.refused' }
  if (code === 'ETIMEDOUT') return { again: false, key: 'shared.timeout' }
  return { again: false }
}
