#!/usr/bin/env node
/**
 * Rebuild `app/` from the two upstream MIT repositories, pinned to exact commits.
 *
 *   node scripts/sync-upstream.mjs            # rebuild from the commits recorded in UPSTREAM.json
 *   node scripts/sync-upstream.mjs --latest   # move both pins to upstream main, then rebuild
 *
 * The guide is two repos: the React app (agharsallah/esp-labs-web) and the PlatformIO firmware
 * (agharsallah/esp-labs) whose sources the code reader displays at build time. Building without
 * the firmware checkout yields an empty code reader, so both are fetched and both are pinned.
 *
 * Nothing upstream is modified: the only post-processing is deleting build artifacts that must not
 * ship inside a DSH plugin (source maps, the service worker, its workbox chunk).
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const VENDOR = join(ROOT, '.upstream')
const APP = join(ROOT, 'app')
const UPSTREAM_FILE = join(ROOT, 'UPSTREAM.json')
const LATEST = process.argv.includes('--latest')

const WEB = { name: 'esp-labs-web', repo: 'https://github.com/agharsallah/esp-labs-web.git' }
const FIRMWARE = { name: 'esp-labs', repo: 'https://github.com/agharsallah/esp-labs.git' }

function run(command, args, cwd, extraEnv = {}) {
  process.stdout.write(`$ ${command} ${args.join(' ')}\n`)
  execFileSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, ...extraEnv },
  })
}

function capture(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8' }).trim()
}

/** capture() for the first run, where the repository has no HEAD yet. */
function tryCapture(command, args, cwd) {
  try {
    return capture(command, args, cwd)
  } catch {
    return ''
  }
}

function record() {
  if (!existsSync(UPSTREAM_FILE)) return null
  try {
    return JSON.parse(readFileSync(UPSTREAM_FILE, 'utf8'))
  } catch {
    return null
  }
}

/** Shallow checkout of one exact commit (works for any SHA, unlike `--branch`). */
function checkout(project, commit) {
  const dir = join(VENDOR, project.name)
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(dir, '.git'))) {
    run('git', ['init', '--quiet'], dir)
    run('git', ['remote', 'add', 'origin', project.repo], dir)
  } else {
    run('git', ['remote', 'set-url', 'origin', project.repo], dir)
  }
  const wanted = commit ?? capture('git', ['ls-remote', 'origin', 'main'], dir).split(/\s+/)[0]
  const head = tryCapture('git', ['rev-parse', 'HEAD'], dir)
  if (head === wanted) {
    process.stdout.write(`= ${project.name} already at ${wanted.slice(0, 7)}\n`)
    return wanted
  }
  run('git', ['fetch', '--quiet', '--depth', '1', 'origin', wanted], dir)
  run('git', ['checkout', '--quiet', '--force', 'FETCH_HEAD'], dir)
  return wanted
}

function build(webRef, firmwareRef) {
  const webDir = join(VENDOR, WEB.name)
  const firmwareDir = join(VENDOR, FIRMWARE.name)
  run('pnpm', ['install', '--frozen-lockfile'], webDir)
  run('pnpm', ['build'], webDir, {
    FIRMWARE_DIR: firmwareDir,
    SITE_URL: 'http://127.0.0.1/', // link previews are meaningless inside the harness
  })
  const dist = join(webDir, 'dist')
  if (!existsSync(join(dist, 'index.html'))) throw new Error('build produced no dist/index.html')

  rmSync(APP, { recursive: true, force: true })
  mkdirSync(APP, { recursive: true })
  cpSync(dist, APP, { recursive: true })

  const removed = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (isBuildNoise(entry.name)) {
        removed.push(relative(APP, full))
        rmSync(full, { force: true })
      }
    }
  }
  walk(APP)

  assertFirmware()
  return { removed, webRef, firmwareRef }
}

/** Artifacts that must not ship: debug maps, and the PWA worker that would cache the harness origin. */
function isBuildNoise(name) {
  if (name.endsWith('.map')) return true
  if (name === 'sw.js' || name === 'sw.js.map') return true
  if (/^workbox-[0-9a-f]+\.js$/.test(name) || /^workbox-[0-9a-f]+\.js\.map$/.test(name)) return true
  return false
}

function assertFirmware() {
  const file = join(APP, 'firmware', 'index.json')
  if (!existsSync(file)) throw new Error('firmware/index.json missing: the code reader would be empty')
  const parsed = JSON.parse(readFileSync(file, 'utf8'))
  const envs = Array.isArray(parsed?.envs) ? parsed.envs : []
  if (envs.length === 0) {
    throw new Error('firmware/index.json lists no environments: FIRMWARE_DIR did not resolve')
  }
  process.stdout.write(`  code reader: ${envs.length} firmware environments\n`)
}

function sizeOf(dir) {
  let total = 0
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else total += statSync(full).size
    }
  }
  walk(dir)
  return total
}

const previous = record()
const webRef = checkout(WEB, LATEST ? null : previous?.web?.commit)
const firmwareRef = checkout(FIRMWARE, LATEST ? null : previous?.firmware?.commit)
const { removed } = build(webRef, firmwareRef)

const manifest = {
  builtAt: new Date().toISOString(),
  web: { repo: 'https://github.com/agharsallah/esp-labs-web', commit: webRef },
  firmware: { repo: 'https://github.com/agharsallah/esp-labs', commit: firmwareRef },
  removed,
}
writeFileSync(UPSTREAM_FILE, `${JSON.stringify(manifest, null, 2)}\n`)

process.stdout.write(
  `\napp/ rebuilt from ${webRef.slice(0, 7)} + ${firmwareRef.slice(0, 7)}\n` +
    `  size: ${(sizeOf(APP) / 1024 / 1024).toFixed(1)} MiB\n` +
    `  removed: ${removed.length} files (` +
    `${removed.filter((f) => f.endsWith('.map')).length} maps, ` +
    `${removed.filter((f) => !f.endsWith('.map')).length} service-worker)\n`,
)
