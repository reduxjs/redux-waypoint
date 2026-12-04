import { lstatSync } from 'node:fs'
import { open, readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'

type Handler = (request: Request) => Response | Promise<Response>

/** Maps each servable URL path, percent-encoded per segment, to the file it serves. */
type AssetIndex = Map<string, string>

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

/**
 * Build an exact URL allowlist once. A request can only select a regular public file that was
 * present at startup. Hidden build metadata, server bundles and symlinks stay private.
 */
async function indexDirectory(directory: string, urlPrefix: string, assets: AssetIndex) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue

    const filePath = join(directory, entry.name)
    const urlPath = urlPrefix + '/' + encodeURIComponent(entry.name)

    // A directory entry describes a symlink itself, so a link is neither a directory nor a file here.
    if (entry.isDirectory()) await indexDirectory(filePath, urlPath, assets)
    else if (entry.isFile()) assets.set(urlPath, filePath)
  }
}

/**
 * Re-encode each segment so equivalent spellings match the index. An encoded slash stays inside
 * its segment, so it cannot reach a nested file. Malformed encoding matches nothing.
 */
function canonicalUrlPath(request: Request): string | undefined {
  const { pathname } = new URL(request.url)

  try {
    return pathname
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
      .join('/')
  } catch {
    return undefined
  }
}

/** If-None-Match uses weak comparison, so a W/ prefix on either tag does not affect the match. */
function matchesIfNoneMatch(request: Request, opaqueTag: string): boolean {
  const requestedTags = request.headers
    .get('If-None-Match')
    ?.split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))

  return requestedTags?.some((tag) => tag === '*' || tag === opaqueTag) ?? false
}

/** Respond with one indexed file, sending no body for HEAD or a matching If-None-Match. */
async function serveFile(request: Request, filePath: string): Promise<Response> {
  const file = await open(filePath)
  let streaming = false

  try {
    const { size, mtimeMs } = await file.stat()
    const opaqueTag = `"${size.toString(16)}-${Math.trunc(mtimeMs).toString(16)}"`
    const headers = new Headers({ ETag: `W/${opaqueTag}`, 'Cache-Control': 'no-cache' })

    if (matchesIfNoneMatch(request, opaqueTag)) return new Response(null, { status: 304, headers })

    headers.set('Content-Length', String(size))
    headers.set('Content-Type', mimeTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream')

    if (request.method === 'HEAD') return new Response(null, { headers })

    const response = new Response(file.readableWebStream({ autoClose: true }), { headers })
    streaming = true

    return response
  } finally {
    // Once streaming, the response body owns the file and closes it with the stream.
    if (!streaming) await file.close()
  }
}

/**
 * Serve the built client files ahead of the application handler. A host can put a CDN in front of
 * this directory, but serving it here means starting the installed CLI is enough to hydrate a document.
 */
export async function withClientAssets(directory: string, handle: Handler): Promise<Handler> {
  if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return handle

  const assets: AssetIndex = new Map()
  await indexDirectory(directory, '', assets)

  return async (request) => {
    const urlPath = canonicalUrlPath(request)
    const filePath = urlPath && assets.get(urlPath)

    if (!filePath) return handle(request)

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    return serveFile(request, filePath)
  }
}
