import { lstatSync } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'

type Handler = (request: Request) => Response | Promise<Response>

const mimeTypes: Record<string, string> = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webm': 'video/webm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/** Build an exact URL allowlist once. A request can only select a regular public file
 * that was present at startup. Hidden build metadata, server bundles and symlinks stay private.
 */
async function indexDirectory(directory: string, prefix: string, files: Map<string, string>) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue

    const file = join(directory, entry.name)
    const url = prefix + '/' + encodeURIComponent(entry.name)

    if (entry.isDirectory()) await indexDirectory(file, url, files)
    else if (entry.isFile()) files.set(url, file)
  }
}

function assetPath(request: Request) {
  const pathname = new URL(request.url).pathname
  try {
    // Normalize spelling within a segment. An encoded slash retains its segment boundary.
    return pathname
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
      .join('/')
  } catch {
    return undefined
  }
}

/** A host can put a CDN in front of this directory. The standalone server also
 * serves it directly, so starting the installed CLI is sufficient to hydrate a document.
 */
export async function withClientAssets(directory: string, handle: Handler): Promise<Handler> {
  if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return handle

  const files = new Map<string, string>()
  await indexDirectory(directory, '', files)

  return async (request) => {
    const url = assetPath(request)
    const file = url && files.get(url)

    if (!file) return handle(request)
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    const descriptor = await open(file)
    let streaming = false

    try {
      const { size, mtimeMs } = await descriptor.stat()
      const etag = `W/"${size.toString(16)}-${Math.trunc(mtimeMs).toString(16)}"`
      const headers = new Headers({ ETag: etag, 'Cache-Control': 'no-cache' })
      const matches = request.headers
        .get('If-None-Match')
        ?.split(',')
        .map((tag) => tag.trim().replace(/^W\//, ''))

      if (matches?.some((tag) => tag === '*' || tag === etag.slice(2)))
        return new Response(null, { status: 304, headers })

      headers.set('Content-Length', String(size))
      headers.set('Content-Type', mimeTypes[extname(file).toLowerCase()] ?? 'application/octet-stream')

      if (request.method === 'HEAD') return new Response(null, { headers })

      const response = new Response(descriptor.readableWebStream({ autoClose: true }), { headers })

      streaming = true

      return response
    } finally {
      if (!streaming) await descriptor.close()
    }
  }
}
