/**
 * dsh-esp-labs · host half.
 *
 * Serves the prebuilt ESP Labs guide (the static bundle in `app/`) from one prefix route on the
 * DSH web server, so the browser half can show it in an iframe on the same origin — no external
 * host, no network, no CORS or frame-ancestors negotiation.
 *
 * The guide itself is an upstream MIT project (agharsallah/esp-labs-web); this file only serves
 * its files. Everything below is defensive: the route is reachable from any page on the origin.
 */
import { createReadStream, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extname, resolve, sep } from 'node:path'

const APP_DIR = fileURLToPath(new URL('./app/', import.meta.url))
const ROUTE = '/esp-labs'
const INDEX = 'index.html'

export const inject = ['webServer']

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.gifv': 'video/mp4',
}

function fail(res, status, message) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
  res.end(message)
}

/** Path under the route → absolute file inside APP_DIR, or null when it escapes or is unknown. */
function resolveInside(relative) {
  let decoded
  try {
    decoded = decodeURIComponent(relative)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const target = resolve(APP_DIR, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`)
  // Prefix check on the resolved path: `..` segments are neutralised by resolve(), and a sibling
  // directory such as `app-evil/` cannot pass the trailing separator test.
  if (target !== APP_DIR.slice(0, -1) && !target.startsWith(APP_DIR)) return null
  return target
}

function fileFor(target) {
  try {
    const stats = statSync(target)
    if (stats.isDirectory()) {
      const index = resolve(target, INDEX)
      const indexStats = statSync(index)
      return indexStats.isFile() ? { file: index, size: indexStats.size } : null
    }
    return stats.isFile() ? { file: target, size: stats.size } : null
  } catch {
    return null
  }
}

function cacheControl(name) {
  if (name === INDEX) return 'no-cache'
  // Vite emits hashed file names for everything under assets/, so those never change content.
  if (name.startsWith('assets/')) return 'public, max-age=31536000, immutable'
  return 'public, max-age=3600'
}

function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    fail(res, 405, 'method not allowed')
    return
  }
  let pathname
  try {
    pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
  } catch {
    fail(res, 400, 'bad request')
    return
  }
  if (pathname === ROUTE) {
    // The bundle uses relative asset URLs, so the trailing slash is what keeps them under the route.
    res.writeHead(301, { location: `${ROUTE}/`, 'cache-control': 'no-store' })
    res.end()
    return
  }
  if (!pathname.startsWith(`${ROUTE}/`)) {
    fail(res, 404, 'not found')
    return
  }
  const relative = pathname.slice(ROUTE.length)
  const target = resolveInside(relative)
  if (target === null) {
    fail(res, 404, 'not found')
    return
  }
  const found = fileFor(target)
  if (found === null) {
    fail(res, 404, 'not found')
    return
  }
  const name = found.file.slice(APP_DIR.length).split(sep).join('/')
  const type = MIME[extname(found.file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, {
    'content-type': type,
    'content-length': found.size,
    'cache-control': cacheControl(name),
    'x-content-type-options': 'nosniff',
    // The guide is same-origin content; nothing here needs to be embeddable elsewhere.
    'content-security-policy': "frame-ancestors 'self'",
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(found.file)
  stream.on('error', () => {
    if (!res.headersSent) fail(res, 500, 'read failed')
    else res.destroy()
  })
  stream.pipe(res)
}

export function apply(ctx) {
  const webServer = ctx.webServer ?? (typeof ctx.get === 'function' ? ctx.get('webServer', false) : undefined)
  if (webServer === undefined || typeof webServer.register !== 'function') {
    console.warn('[dsh-esp-labs] webServer unavailable: the /esp-labs route was not registered')
    return
  }
  const route = { kind: 'prefix', path: ROUTE, handler }
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => webServer.register(route), 'esp-labs: /esp-labs static route')
    return
  }
  webServer.register(route)
}
