import assert from 'node:assert/strict'
import { test } from 'node:test'
import plugin from '../src/index.ts'
import type { Snapshot } from '../src/ledger.ts'
import { Models } from '../src/rpc.ts'

function createMockContext(options: { failHook?: boolean } = {}) {
  const stored = new Map<string, unknown>()
  const emitted: { name: string; payload: unknown }[] = []
  let handlers: Record<string, (input: unknown) => Promise<unknown>> = {}
  let hookFn: ((event: { kind: string; sessionID: string; model: { id: string }; response: Response }) => void) | undefined
  let hookFilter: unknown
  let rpcDisposed = false
  let hookDisposed = false

  const ctx = {
    storage: {
      async get(key: string) { return stored.get(key) },
      async set(key: string, value: unknown) { stored.set(key, structuredClone(value)) },
    },
    rpc: {
      async register(definition: typeof Models, impl: typeof handlers) {
        assert.equal(definition.id, 'openrouter-models')
        handlers = impl
        return {
          events: {
            async emit(name: string, payload: unknown) {
              emitted.push({ name, payload })
            },
          },
          async dispose() { rpcDisposed = true },
        }
      },
    },
    session: {
      async hook(name: string, fn: NonNullable<typeof hookFn>, filter: unknown) {
        assert.equal(name, 'http.response')
        if (options.failHook) throw new Error('hook failed')
        hookFn = fn
        hookFilter = filter
        return {
          async dispose() { hookDisposed = true },
        }
      },
    },
  }

  return {
    ctx,
    stored,
    emitted,
    get handlers() { return handlers },
    get hookFn() { return hookFn! },
    get hookFilter() { return hookFilter },
    get rpcDisposed() { return rpcDisposed },
    get hookDisposed() { return hookDisposed },
  }
}

test('server plugin filters primary OpenRouter calls, emits valid snapshots, and disposes cleanly', async () => {
  const mock = createMockContext()
  const teardown = await plugin.setup(mock.ctx as never)
  assert.deepEqual(mock.hookFilter, { providerID: 'openrouter' })

  const auxEvent = {
    kind: 'title',
    sessionID: 'ses-1',
    model: { id: 'openrouter/auto-code' },
    response: new Response('data: {"model":"vendor/aux"}\n\n', {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    }),
  }
  mock.hookFn(auxEvent)
  await auxEvent.response.text()
  assert.equal(mock.emitted.length, 0)

  const primaryEvent = {
    kind: 'primary',
    sessionID: 'ses-1',
    model: { id: 'openrouter/auto-code' },
    response: new Response('data: {"model":"anthropic/claude-sonnet-4.5"}\n\n', {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    }),
  }
  mock.hookFn(primaryEvent)
  await primaryEvent.response.text()

  const snap = (await mock.handlers.get({ sessionID: 'ses-1' })) as Snapshot
  assert.equal(snap.sessionID, 'ses-1')
  assert.equal(typeof snap.epoch, 'string')
  assert.equal(snap.epoch.length > 0, true)
  assert.deepEqual(snap.models, [{ id: 'anthropic/claude-sonnet-4.5', count: 1, active: false }])
  assert.equal(mock.emitted.length, 2)
  assert.equal(mock.emitted[0].name, 'updated')
  assert.equal((mock.emitted[0].payload as Snapshot).models[0].active, true)
  assert.equal((mock.emitted[1].payload as Snapshot).models[0].active, false)

  await teardown?.()
  assert.equal(mock.hookDisposed, true)
  assert.equal(mock.rpcDisposed, true)
  assert.deepEqual(mock.stored.get('sessions/ses-1'), { 'anthropic/claude-sonnet-4.5': 1 })
})

test('server plugin disposes RPC registration if hook registration fails', async () => {
  const mock = createMockContext({ failHook: true })
  await assert.rejects(async () => { await plugin.setup(mock.ctx as never) }, /hook failed/)
  assert.equal(mock.rpcDisposed, true)
})
