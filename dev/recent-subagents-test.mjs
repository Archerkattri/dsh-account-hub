import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { createRecentSubagents } from '../lib/recent-subagents.js'

const projection = rows => JSON.stringify({ record: { rows } })
const root = values => projection({ subagentCatalog: { val: { head: { values } } } })
const children = Array.from({ length: 10 }, (_, i) => ({
  childId: String(i), childCreatedAt: i === 0 ? 100 : i, name: 'worker', label: String(i),
}))
const single = root([{ childId: 'other', childCreatedAt: 50 }])
const files = new Map([['a.json', root(children)], ['b.json', single], ['9.json', projection({
  title: { val: 'one' },
  modelSelection: { val: { lastUsed: { model: 'm', provider: 'p', reasoningEffort: 'high' } } },
})]])
let time = 0
let reads = []
let scans = 0
let inode = 1
const recent = createRecentSubagents('fixture', {
  readdirSync() { scans++; return [...files.keys()] },
  statSync(path) { return { ino: basename(path) === 'a.json' ? inode : 0 } },
  readFileSync(path) {
    const name = basename(path)
    reads.push(name)
    if (!files.has(name)) throw Error('missing')
    return files.get(name)
  },
}, () => time)
function refresh() {
  time += 60_000
  reads = []
  return recent()
}
const first = recent()
assert.deepEqual(first.map(row => row.id), ['9', '8', '7', '6', '5', '4', '3', '2'])
assert.deepEqual(first[0], { id: '9', name: 'worker', label: '9', title: 'one', model: 'm', provider: 'p', effort: 'high' })
assert.deepEqual(first[1], { id: '8', name: 'worker', label: '8' })
files.set('9.json', projection({ title: { val: 'two' } }))
time = 59_999
assert.equal(recent(), first)
assert.equal(scans, 1)
time = 0
assert.equal(refresh()[0].title, 'two')
assert.equal(reads.length, 8)
files.set('a.json', '{')
inode++
assert.equal(refresh()[0].id, 'other')
files.set('a.json', root(children)) // Same fingerprint as the malformed write.
assert.equal(refresh()[0].id, '9')
files.set('c.json', files.get('a.json'))
files.delete('a.json')
assert.equal(refresh()[0].id, '9')
assert.ok(reads.includes('c.json'))
files.delete('c.json')
assert.equal(refresh()[0].id, 'other')
files.set('a.json', root([{ childId: 'tie', childCreatedAt: 50 }]))
assert.equal(refresh()[0].id, 'other')
files.delete('b.json')
assert.equal(refresh()[0].id, 'tie')
files.clear()
assert.deepEqual(refresh(), [])
for (let i = 0; i < 1024; i++) files.set(i + '.json', '{}')
files.set('overflow.json', single)
assert.equal(refresh()[0].id, 'other')
assert.equal(refresh()[0].id, 'other')
assert.deepEqual(reads, ['overflow.json', 'other.json'])
console.log('Recent subagents checks passed')
