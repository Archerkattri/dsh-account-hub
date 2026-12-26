import * as fs from 'node:fs'
import { join } from 'node:path'

const MAX_FILES = 1024

function fingerprint(io, path) {
  try {
    const { dev, ino, size, mtimeNs, ctimeNs } = io.statSync(path, { bigint: true })
    return [dev, ino, size, mtimeNs, ctimeNs].join(':')
  } catch { return undefined }
}

// Keep only the ranking key and displayed tail, including a negative result
// for valid projections that have no children.
function summarize(text) {
  const catalog = JSON.parse(text)?.record?.rows?.subagentCatalog?.val?.head?.values
  if (!Array.isArray(catalog) || !catalog.length) return null
  return {
    newest: Math.max(...catalog.map(child => Number(child.childCreatedAt) || 0)),
    tail: catalog.slice(-8).reverse().map(({ childId, name, label }) => ({ childId, name, label })),
  }
}

function describeChild(io, dir, child) {
  let route = {}
  try {
    const record = JSON.parse(io.readFileSync(join(dir, `${child.childId}.json`), 'utf8'))?.record
    route = record?.rows?.modelSelection?.val?.lastUsed ?? {}
    const title = record?.rows?.title?.val
    return {
      id: child.childId,
      name: child.name,
      label: child.label,
      title: typeof title === 'string' ? title : undefined,
      model: route.model,
      provider: route.provider,
      effort: route.reasoningEffort,
    }
  } catch { return { id: child.childId, name: child.name, label: child.label } }
}

export function createRecentSubagents(dir, io = fs, now = Date.now) {
  let previous = new Map()
  let at = -Infinity
  let value = []
  return function recentSubagents() {
    if (now() - at < 60_000) return value
    let names
    try { names = io.readdirSync(dir) } catch { names = [] }
    const next = new Map()
    let winner
    for (const file of names) {
      if (!file.endsWith('.json')) continue
      const path = join(dir, file)
      const stamp = fingerprint(io, path)
      let entry = previous.get(file)
      if (!entry || entry.stamp !== stamp) {
        try {
          entry = { stamp, root: summarize(io.readFileSync(path, 'utf8')) }
        } catch { continue } // Retry unreadable or partial writes next refresh.
      }
      if (stamp !== undefined && next.size < MAX_FILES) next.set(file, entry)
      // Strict comparison preserves directory order on ties, even after renames.
      if (entry.root && (!winner || entry.root.newest > winner.newest)) winner = entry.root
    }
    previous = next
    // Child routes and titles can change independently of the catalog.
    value = winner ? winner.tail.map(child => describeChild(io, dir, child)) : []
    at = now()
    return value
  }
}
