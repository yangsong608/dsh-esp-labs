#!/usr/bin/env node
/**
 * Contract check for the browser half, without a browser.
 *
 * Loads client.js with a stub module loader and a stub React, then asserts what the harness
 * depends on: the module id, the declared slot injection, the `main` panel key, the sidebar entry
 * that opens it, and the iframe pointing at the host route. Catches the failures that a typo
 * produces and that installation alone would not reveal (a panel that never appears).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const CLIENT = fileURLToPath(new URL('../client.js', import.meta.url))
const PANEL_ID = 'esp-labs'

const registrations = []
let loaded = null

const React = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
}

const modules = { react: React }
const context = {
  window: {
    __ModuleLoader__: {
      load(entry) {
        loaded = entry
      },
    },
  },
  require: (name) => {
    if (!(name in modules)) throw new Error(`unexpected require('${name}')`)
    return modules[name]
  },
  console,
}
context.globalThis = context
vm.createContext(context)
vm.runInContext(readFileSync(CLIENT, 'utf8'), context, { filename: 'client.js' })

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}\n`)
}

check('module registers itself', loaded?.id === 'dsh-esp-labs', `id: ${loaded?.id}`)

const module = loaded.factory((name) => {
  if (!(name in modules)) throw new Error(`unexpected require('${name}')`)
  return modules[name]
})
check('declares slots injection', Array.isArray(module.inject) && module.inject.includes('slots'))

const ctx = {
  slots: {
    inject(slot, contribute) {
      contribute()
      return undefined
    },
    register(options, component) {
      registrations.push({ options, component })
      return { options }
    },
  },
}
module.apply(ctx)

const main = registrations.find((entry) => entry.options.name === 'main')
const sidebar = registrations.find((entry) => entry.options.name === 'sidebar.panellist')

check('registers the main panel', main?.options.key === PANEL_ID, `key: ${main?.options.key}`)
check(
  'registers the sidebar entry',
  sidebar?.options.id === PANEL_ID && typeof sidebar.options.label === 'function',
  `id: ${sidebar?.options.id}, label: ${sidebar?.options.label?.()}`,
)
check('sidebar entry has an icon component', typeof sidebar?.component === 'function')
check('panel and entry share one id', main?.options.key === sidebar?.options.id, PANEL_ID)

// Render once: the panel must put an iframe on the host route, and nothing else that loads content.
const tree = main.component()
const flatten = (node, out = []) => {
  if (node === null || node === undefined) return out
  if (Array.isArray(node)) {
    for (const child of node) flatten(child, out)
    return out
  }
  if (typeof node === 'object' && node.type) {
    out.push(node)
    for (const child of node.children ?? []) flatten(child, out)
  }
  return out
}
const nodes = flatten(tree)
const frame = nodes.find((node) => node.type === 'iframe')
check('panel renders an iframe', frame !== undefined)
check('iframe points at the host route', frame?.props?.src === '/esp-labs/', `src: ${frame?.props?.src}`)

const failed = results.filter((entry) => !entry.ok)
process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`)
process.exit(failed.length === 0 ? 0 : 1)
