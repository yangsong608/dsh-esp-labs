#!/usr/bin/env node
/**
 * Live check of the /esp-labs route served by a running DSH web server.
 *
 *   node scripts/verify-route.mjs                 # http://127.0.0.1:65522
 *   node scripts/verify-route.mjs http://host:port
 *
 * Checks the parts that can silently regress: the document loads, a hashed asset loads with the
 * right cache policy, the firmware payload is non-empty, and the route does not leak files from the
 * plugin package through `..`.
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.argv[2] ?? 'http://127.0.0.1:65522').replace(/\/+$/, '')
const ROUTE = `${BASE}/esp-labs`
const APP = fileURLToPath(new URL('../app/', import.meta.url))

const results = []
function report(name, ok, detail) {
  results.push({ name, ok, detail })
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}\n`)
}

async function get(url) {
  const response = await fetch(url, { redirect: 'manual' })
  const body = response.status === 200 ? await response.text() : ''
  return { status: response.status, headers: response.headers, body }
}

const document = await get(`${ROUTE}/`)
report('document', document.status === 200 && document.body.includes('id="root"'), `HTTP ${document.status}`)
report('document is html', document.headers.get('content-type')?.includes('text/html') ?? false)

const assets = readdirSync(join(APP, 'assets')).filter((name) => name.endsWith('.js')).sort()
const asset = await get(`${ROUTE}/assets/${encodeURIComponent(assets[0])}`)
report('hashed asset', asset.status === 200, `${assets[0]} HTTP ${asset.status}`)
report('immutable cache', (asset.headers.get('cache-control') ?? '').includes('immutable'), asset.headers.get('cache-control') ?? '')

const firmware = await get(`${ROUTE}/firmware/index.json`)
let envs = 0
try {
  envs = JSON.parse(firmware.body).envs.length
} catch {
  envs = 0
}
report('firmware payload', firmware.status === 200 && envs > 0, `${envs} environments`)

const reference = await get(`${ROUTE}/reference/index.json`)
report('reference payload', reference.status === 200, `HTTP ${reference.status}`)

const traversal = await get(`${ROUTE}/../package.json`)
report('traversal blocked', traversal.status === 404, `HTTP ${traversal.status}`)

const method = await fetch(`${ROUTE}/`, { method: 'POST' })
report('non-GET rejected', method.status === 405, `HTTP ${method.status}`)

const failed = results.filter((entry) => !entry.ok)
process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`)
process.exit(failed.length === 0 ? 0 : 1)
