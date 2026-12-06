/** Read a path from the service at the request's origin. The tests serve it and decide when each read answers. */
export async function readUpstream(request: Request, path: string) {
  const response = await fetch(new URL(path, request.url), { signal: request.signal })
  if (!response.ok) throw new Error(`Private upstream failure for ${path}`)

  return response.text()
}
