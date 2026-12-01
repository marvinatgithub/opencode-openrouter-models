import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aggregateSnapshots, createLedger, mergeSnapshot, modelLabel, unknownModelID, type Snapshot, type Storage } from '../src/ledger.ts'

function memoryStorage(initial: Record<string, unknown> = {}): Storage & { writes: number; raw(key: string): unknown } {
  const data = new Map(Object.entries(initial))
  return {
    writes: 0,
    raw(key) { return data.get(key) },
    async get(key) { return data.get(key) },
    async set(key, value) { this.writes++; data.set(key, structuredClone(value)) },
  }
}

test('persists counts per session and restores them inactive after restart', async () => {
  const storage = memoryStorage()
  const first = createLedger(() => {}, storage)
  const stop = first.observe('ses-1', 'anthropic/claude-sonnet-4.5')
  first.observe('ses-2', 'openai/gpt-5')()
  await first.flush()
  assert.equal(storage.writes >= 2, true)
  stop()

  const restarted = createLedger(() => {}, storage)
  const snap1 = await restarted.getAsync('ses-1')
  const snap2 = await restarted.getAsync('ses-2')
  assert.deepEqual(snap1.models, [{ id: 'anthropic/claude-sonnet-4.5', count: 1, active: false }])
  assert.deepEqual(snap2.models, [{ id: 'openai/gpt-5', count: 1, active: false }])
})

test('merges persisted counts with observations that arrive before hydration finishes and persists merged totals', async () => {
  let resolveRead!: (value: unknown) => void
  const written: Record<string, number>[] = []
  const storage: Storage = {
    get: () => new Promise(resolve => { resolveRead = resolve }),
    set: async (_key, value) => { written.push(structuredClone(value)) },
  }
  const updates: number[] = []
  const ledger = createLedger(s => updates.push(s.models[0]?.count ?? 0), storage)
  const pending = ledger.getAsync('ses-1')
  const stop = ledger.observe('ses-1', 'anthropic/claude-sonnet-4.5')
  assert.equal(written.length, 0)
  resolveRead({ 'anthropic/claude-sonnet-4.5': 3, 'openai/gpt-5': 1 })
  const snap = await pending
  await ledger.flush()
  assert.deepEqual(snap.models, [
    { id: 'anthropic/claude-sonnet-4.5', count: 4, active: true },
    { id: 'openai/gpt-5', count: 1, active: false },
  ])
  assert.deepEqual(written, [{ 'anthropic/claude-sonnet-4.5': 4, 'openai/gpt-5': 1 }])
  stop()
  assert.equal(ledger.get('ses-1').models[0].active, false)
  assert.equal(updates.includes(4), true)
})

test('does not overwrite persisted totals on storage read failure and retries cleanly', async () => {
  let failRead = true
  let persisted: Record<string, number> = { 'openai/gpt-5': 3 }
  const storage: Storage = {
    async get() {
      if (failRead) throw new Error('transient read error')
      return persisted
    },
    async set(_key, value) {
      persisted = structuredClone(value)
    },
  }
  const ledger = createLedger(() => {}, storage)
  const stop = ledger.observe('ses-1', 'anthropic/claude-sonnet-4.5')
  await ledger.flush()
  assert.deepEqual(persisted, { 'openai/gpt-5': 3 })

  failRead = false
  const snap = await ledger.getAsync('ses-1')
  assert.deepEqual(snap.models, [
    { id: 'openai/gpt-5', count: 3, active: false },
    { id: 'anthropic/claude-sonnet-4.5', count: 1, active: true },
  ])
  ledger.observe('ses-1', 'anthropic/claude-sonnet-4.5')()
  await ledger.flush()
  assert.deepEqual(persisted, { 'openai/gpt-5': 3, 'anthropic/claude-sonnet-4.5': 2 })
  stop()
})

test('ignores malformed persisted entries and does not retain empty sessions', async () => {
  let reads = 0
  const storage: Storage = {
    async get(key) {
      reads++
      if (key === 'sessions/bad') {
        return {
          '__proto__': 9,
          'constructor': 4,
          'toString': 2,
          'no-slash': 3,
          [`vendor/${'x'.repeat(260)}`]: 2,
          'vendor/zero': 0,
          'vendor/neg': -1,
          'vendor/float': 1.5,
          'vendor/str': '2',
          'vendor/ok': 2,
        }
      }
      return undefined
    },
    async set() {},
  }
  const ledger = createLedger(() => {}, storage)
  const bad = await ledger.getAsync('bad')
  assert.deepEqual(bad.models, [{ id: 'vendor/ok', count: 2, active: false }])

  const empty1 = await ledger.getAsync('empty-ses')
  const empty2 = await ledger.getAsync('empty-ses')
  assert.deepEqual(empty1.models, [])
  assert.deepEqual(empty2.models, [])
  assert.equal(reads, 3)
})

test('client snapshot merge handles revisions, sessions, and server epoch changes', () => {
  const newer = { sessionID: 'ses-1', epoch: 'ep-1', revision: 5, models: [{ id: 'a/x', count: 2, active: true }] }
  const sameRev = { sessionID: 'ses-1', epoch: 'ep-1', revision: 5, models: [{ id: 'a/x', count: 99, active: false }] }
  const stale = { sessionID: 'ses-1', epoch: 'ep-1', revision: 2, models: [{ id: 'a/x', count: 1, active: false }] }
  const restarted = { sessionID: 'ses-1', epoch: 'ep-2', revision: 1, models: [{ id: 'a/x', count: 2, active: false }] }
  const other = { sessionID: 'ses-2', epoch: 'ep-1', revision: 9, models: [{ id: 'b/y', count: 9, active: false }] }
  assert.equal(mergeSnapshot('ses-1', newer, stale), newer)
  assert.equal(mergeSnapshot('ses-1', newer, sameRev), newer)
  assert.equal(mergeSnapshot('ses-1', newer, other), newer)
  assert.equal(mergeSnapshot('ses-1', stale, newer), newer)
  assert.equal(mergeSnapshot('ses-1', newer, restarted), restarted)
})

test('aggregates parent and subagent snapshots by summing counts, preserving active state, and sorting', () => {
  const parent = {
    sessionID: 'ses-root',
    epoch: 'ep-1',
    revision: 3,
    models: [
      { id: 'google/gemini-4-hydrogen', count: 10, active: false },
      { id: 'anthropic/claude-opus-5.5', count: 1, active: false },
    ],
  }
  const child1 = {
    sessionID: 'ses-sub-1',
    epoch: 'ep-1',
    revision: 2,
    models: [
      { id: 'google/gemini-4-neon', count: 13, active: true },
      { id: 'google/gemini-4-hydrogen', count: 2, active: false },
    ],
  }
  const child2 = {
    sessionID: 'ses-sub-2',
    epoch: 'ep-1',
    revision: 1,
    models: [{ id: 'google/gemini-4-neon', count: 11, active: false }],
  }
  assert.deepEqual(aggregateSnapshots([parent, undefined, child1, child2]), [
    { id: 'google/gemini-4-neon', count: 24, active: true },
    { id: 'google/gemini-4-hydrogen', count: 12, active: false },
    { id: 'anthropic/claude-opus-5.5', count: 1, active: false },
  ])
})

test('record counts unknown without activity, persists, restores, and sorts by count', async () => {
  assert.equal(unknownModelID, 'openrouter/unknown')
  assert.equal(modelLabel(unknownModelID), 'unknown')
  const storage = memoryStorage()
  const snapshots: Snapshot[] = []
  const ledger = createLedger(s => snapshots.push(s), storage)
  ledger.record('ses-1', unknownModelID)
  assert.equal(snapshots.length, 1)
  assert.deepEqual(snapshots[0].models, [{ id: unknownModelID, count: 1, active: false }])
  assert.equal(snapshots[0].revision, 1)

  ledger.observe('ses-1', 'zeta/model')()
  ledger.record('ses-1', unknownModelID)
  ledger.record('ses-1', unknownModelID)
  assert.equal(snapshots.every(s => !s.models.some(m => m.id === unknownModelID && m.active)), true)
  assert.deepEqual(ledger.get('ses-1').models, [
    { id: unknownModelID, count: 3, active: false },
    { id: 'zeta/model', count: 1, active: false },
  ])
  ledger.observe('ses-1', 'zeta/model')()
  ledger.observe('ses-1', 'zeta/model')()
  ledger.observe('ses-1', 'alpha/model')()
  // Ties sort by label: "model" < "unknown".
  assert.deepEqual(ledger.get('ses-1').models.map(m => [m.id, m.count]), [
    ['zeta/model', 3],
    [unknownModelID, 3],
    ['alpha/model', 1],
  ])
  await ledger.flush()
  assert.deepEqual(storage.raw('sessions/ses-1'), { [unknownModelID]: 3, 'zeta/model': 3, 'alpha/model': 1 })

  const restarted = createLedger(() => {}, storage)
  const restored = await restarted.getAsync('ses-1')
  assert.deepEqual(restored.models.find(m => m.id === unknownModelID), { id: unknownModelID, count: 3, active: false })
})
