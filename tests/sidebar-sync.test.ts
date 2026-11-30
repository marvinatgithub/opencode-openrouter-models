import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Snapshot } from '../src/ledger.ts'
import { createSidebarSync } from '../src/sidebar-sync.ts'

const snapshot = (sessionID: string, id: string, count: number, epoch = 'project'): Snapshot => ({
  sessionID, epoch, revision: 1, models: [{ id, count, active: false }],
})

const grok = snapshot('root', 'x-ai/grok-4.7', 2)
const stale = snapshot('root', 'google/gemini-4-hydrogen', 97, 'default')
const neon = snapshot('child', 'google/gemini-4-neon', 24)

test('waits for metadata and refreshes each family member in its own location', async () => {
  let rows: Snapshot['models'] = []
  const calls: Array<[string, string]> = []
  const sidebar = createSidebarSync(async ({ sessionID }, { location }) => {
    calls.push([sessionID, location.directory])
    if (sessionID === 'root' && location.directory === '/project') return grok
    if (sessionID === 'child' && location.directory === '/worktree') return neon
    return stale
  }, next => { rows = next })

  sidebar.setTargets(new Map([['root', undefined], ['child', '/worktree']]))
  await Promise.resolve()
  assert.deepEqual(calls, [['child', '/worktree']])
  assert.deepEqual(rows, neon.models)

  sidebar.setTargets(new Map([['root', '/project'], ['child', '/worktree']]))
  await Promise.resolve()
  assert.deepEqual(rows, [...neon.models, ...grok.models])

  calls.length = 0
  sidebar.refresh()
  await Promise.resolve()
  assert.deepEqual(calls, [['child', '/worktree'], ['root', '/project']])
  assert.deepEqual(rows, [...neon.models, ...grok.models])
  sidebar.dispose()
})

test('rejects stale replies and events after a target changes location', async () => {
  let rows: Snapshot['models'] = []
  const requests: Array<{ signal: AbortSignal; resolve: (result: Snapshot) => void }> = []
  const sidebar = createSidebarSync((_input, { signal }) => new Promise(resolve => {
    requests.push({ signal, resolve })
  }), next => { rows = next })

  sidebar.setTargets(new Map([['root', '/old']]))
  sidebar.update(stale, '/old')
  assert.deepEqual(rows, stale.models)

  sidebar.setTargets(new Map([['root', '/project']]))
  assert.equal(requests[0].signal.aborted, true)
  assert.deepEqual(rows, [])

  requests[1].resolve(grok)
  await Promise.resolve()
  requests[0].resolve(stale)
  await Promise.resolve()
  sidebar.update(stale, '/old')
  sidebar.update(stale, undefined)
  assert.deepEqual(rows, grok.models)

  const live = { ...grok, revision: 2, models: [{ ...grok.models[0], active: true }] }
  sidebar.update(live, '/project')
  assert.deepEqual(rows, live.models)

  sidebar.setTargets(new Map())
  sidebar.update(live, '/project')
  assert.deepEqual(rows, [])
  sidebar.dispose()
})
