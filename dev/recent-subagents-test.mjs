import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createRecentSubagents } from '../lib/recent-subagents.js'

const dir = mkdtempSync(join(tmpdir(), 'projection-test-'))
const file = id => join(dir, id + '.json')
const write = (id, rows) => writeFileSync(file(id), JSON.stringify({ record: { rows } }))
const root = values => ({ subagentCatalog: { val: { head: { values } } } })
const child = (childId, childCreatedAt) => ({ childId, childCreatedAt, name: childId, label: 'task' })
const reads = []
let time = 0
const recent = createRecentSubagents(() => dir, (path, encoding) => {
  reads.push(basename(path))
  return readFileSync(path, encoding)
}, () => time)
function refresh() {
  time += 60_000
  reads.length = 0
  return recent()
}

try {
  const children = Array.from({ length: 10 }, (_, i) => child(String(i), i))
  children[0].childCreatedAt = 99
  write('a', root(children))
  write('b', root([child('other', 99)]))
  write('9', { title: { val: 'first' } })
  writeFileSync(file('bad'), '{')
  const rows = recent()
  assert.deepEqual(rows.map(row => row.id), ['9', '8', '7', '6', '5', '4', '3', '2'])
  assert.equal(rows[0].title, 'first')
  assert.deepEqual(rows[1], { id: '8', name: '8', label: 'task' })
  write('9', { title: { val: 'second' }, modelSelection: { val: {
    lastUsed: { model: 'm', provider: 'p', reasoningEffort: 'high' },
  } } })
  reads.length = 0
  time = 59_999
  assert.equal(recent(), rows)
  assert.equal(reads.length, 0)
  time++
  assert.deepEqual(recent()[0], { id: '9', name: '9', label: 'task', title: 'second',
    model: 'm', provider: 'p', effort: 'high' })
  assert.ok(!reads.includes('a.json') && !reads.includes('b.json'))
  assert.ok(reads.includes('bad.json'))
  write('bad', root([child('fixed', 100)]))
  assert.equal(refresh()[0].id, 'fixed')
  renameSync(file('bad'), join(dir, 'ignored'))
  assert.equal(refresh()[0].id, '9')
  write('a', root([child('changed', 101)]))
  assert.equal(refresh()[0].id, 'changed')
  rmSync(file('a'))
  assert.equal(refresh()[0].id, 'other')
  writeFileSync(file('b'), '{')
  assert.deepEqual(refresh(), [])
} finally {
  rmSync(dir, { recursive: true, force: true })
}
