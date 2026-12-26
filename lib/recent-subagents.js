import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_FILES = 2048

function summarize(path, read) {
  const record = JSON.parse(read(path, 'utf8'))?.record
  const catalog = record?.rows?.subagentCatalog?.val?.head?.values
  if (!Array.isArray(catalog) || !catalog.length) return null
  const newest = Math.max(...catalog.map(child => Number(child.childCreatedAt) || 0))
  const children = catalog.slice(-8).reverse().map(({ childId, name, label }) => ({ childId, name, label }))
  return { newest, children }
}

/** Cache only catalog summaries. Read the selected children fresh on each expiry. */
export function createRecentSubagents(directory, read = readFileSync, now = Date.now) {
  let at = -Infinity
  let value = []
  let previous = new Map()
  return function recentSubagents() {
    if (now() - at < 60_000) return value
    const dir = directory()
    const next = new Map()
    let winner
    let names = []
    try { names = readdirSync(dir) } catch { /* unavailable directory */ }
    for (const file of names) {
      if (!file.endsWith('.json')) continue
      const path = join(dir, file)
      try {
        const cached = previous.get(path)
        let stamp
        if (next.size < MAX_FILES) {
          try {
            const s = statSync(path, { bigint: true })
            stamp = [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':')
          } catch { /* fall back to an uncached read */ }
        }
        const root = stamp && cached?.stamp === stamp ? cached.root : summarize(path, read)
        if (stamp) next.set(path, { stamp, root })
        // Strict comparison keeps directory order for ties, like the stable sort.
        if (root && (!winner || root.newest > winner.newest)) winner = root
      } catch { /* retry unreadable or malformed files next refresh */ }
    }
    previous = next
    value = (winner?.children ?? []).map(child => {
      let route = {}
      try {
        const record = JSON.parse(read(join(dir, `${child.childId}.json`), 'utf8'))?.record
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
    })
    at = now()
    return value
  }
}
