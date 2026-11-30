import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeResponse } from '../src/capture.ts'

const bytes = (value: string) => new TextEncoder().encode(value)
const headers = { 'content-type': 'text/event-stream' }

test('reports the first resolved model before EOF, once, without changing the stream', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const events: string[] = []
  const reader = observeResponse(new Response(body, { headers }), 'openrouter/auto-code', id => events.push(id), () => events.push('end')).body!.getReader()
  for (const chunk of ['data: {"model":"openrouter/auto-code"}\r\n\r\ndata: {"mo', 'del":"vendor/actual"}\r\n\r', '\ndata: {"model":"vendor/actual"}\n\n']) {
    source.enqueue(bytes(chunk))
    assert.deepEqual((await reader.read()).value, bytes(chunk))
  }
  assert.deepEqual(events, ['vendor/actual'])
  source.close()
  assert.equal((await reader.read()).done, true)
  assert.deepEqual(events, ['vendor/actual', 'end'])
})

test('passes cancellation upstream without counting an unidentified response', async () => {
  let reason: unknown
  let reads = 0
  const body = new ReadableStream<Uint8Array>({ pull() { reads++ }, cancel(value) { reason = value } }, { highWaterMark: 0 })
  const events: string[] = []
  const response = observeResponse(new Response(body, { headers }), 'openrouter/auto-code', id => events.push(id), () => events.push('end'))
  await response.body!.cancel('stop')
  assert.equal(reads, 0)
  assert.equal(reason, 'stop')
  assert.deepEqual(events, [])
})

test('keeps the observation and clears activity on stream failure', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const events: string[] = []
  const reader = observeResponse(new Response(body, { headers }), 'openrouter/auto-code', id => events.push(id), () => events.push('end')).body!.getReader()
  source.enqueue(bytes('data: {"model":"vendor/actual"}\n\n'))
  await reader.read()
  const failure = new Error('fixture disconnect')
  source.error(failure)
  await assert.rejects(reader.read(), error => error === failure)
  assert.deepEqual(events, ['vendor/actual', 'end'])
})

test('counts separate JSON responses, clears activity on completion, and ignores unsuccessful responses', async () => {
  const events: string[] = []
  for (const status of [200, 500, 200]) {
    const original = Response.json({ model: 'vendor/actual' }, { status })
    const observed = observeResponse(original, 'openrouter/auto-code', id => events.push(id), () => events.push('end'))
    assert.deepEqual(await observed.json(), { model: 'vendor/actual' })
    assert.equal(observed.status, status)
  }
  assert.deepEqual(events, ['vendor/actual', 'end', 'vendor/actual', 'end'])
})

test('ignores unsupported content types without altering body', async () => {
  const events: string[] = []
  const original = new Response('{"model":"vendor/actual"}', { status: 200, headers: { 'content-type': 'text/plain' } })
  const observed = observeResponse(original, 'openrouter/auto-code', id => events.push(id), () => events.push('end'))
  assert.equal(observed, original)
  assert.equal(await observed.text(), '{"model":"vendor/actual"}')
  assert.deepEqual(events, [])
})

test('filters malformed model IDs and echoed aliases', async () => {
  const seen: string[] = []
  const payload = [
    'data: {"model":"no-slash"}\n\n',
    'data: {"model":"bad model/name"}\n\n',
    `data: {"model":"vendor/${'x'.repeat(260)}"}\n\n`,
    'data: {"model":"openrouter/free"}\n\n',
    'data: {"model":"custom/free"}\n\n',
    'data: {"model":"vendor/actual"}\n\n',
  ].join('')
  const response = new Response(payload, { headers })
  const observed = observeResponse(response, 'custom/free', id => seen.push(id), () => seen.push('end'))
  assert.equal(await observed.text(), payload)
  assert.deepEqual(seen, ['vendor/actual', 'end'])
})

test('drops oversized SSE frames and recovers on the next valid frame', async () => {
  const huge = 'x'.repeat(270 * 1024)
  const payload = `data: {"pad":"${huge}"}\ndata: {"model":"vendor/ignored"}\n\ndata: {"model":"vendor/recovered"}\n\n`
  const events: string[] = []
  const observed = observeResponse(new Response(payload, { headers }), 'openrouter/auto-code', id => events.push(id), () => events.push('end'))
  assert.equal(await observed.text(), payload)
  assert.deepEqual(events, ['vendor/recovered', 'end'])

  const jsonEvents: string[] = []
  const hugeJson = JSON.stringify({ model: 'vendor/ignored', pad: huge })
  const observedJson = observeResponse(
    new Response(hugeJson, { headers: { 'content-type': 'application/json' } }),
    'openrouter/auto-code',
    id => jsonEvents.push(id),
    () => jsonEvents.push('end'),
  )
  assert.equal(await observedJson.text(), hugeJson)
  assert.deepEqual(jsonEvents, [])
})

test('isolates observer callback errors from the provider stream', async () => {
  const payload = 'data: {"model":"vendor/actual"}\n\n'
  const observed = observeResponse(
    new Response(payload, { headers }),
    'openrouter/auto-code',
    () => { throw new Error('observer boom') },
    () => { throw new Error('ended boom') },
  )
  assert.equal(await observed.text(), payload)
})
