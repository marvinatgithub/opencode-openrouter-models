import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeResponse } from '../src/capture.ts'

const bytes = (value: string) => new TextEncoder().encode(value)
const headers = { 'content-type': 'text/event-stream' }

// Wraps a response and records every capture callback in order.
function track(response: Response) {
  const events: string[] = []
  const observed = observeResponse(response,
    id => events.push(id),
    () => events.push('end'),
    () => events.push('unknown'))
  return { events, observed }
}

test('reports the first resolved model before EOF, once, without changing the stream', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const { events, observed } = track(new Response(body, { headers }))
  const reader = observed.body!.getReader()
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
  const { events, observed } = track(new Response(body, { headers }))
  await observed.body!.cancel('stop')
  assert.equal(reads, 0)
  assert.equal(reason, 'stop')
  assert.deepEqual(events, [])
})

test('stopping after alias-only frames counts nothing', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const { events, observed } = track(new Response(body, { headers }))
  const reader = observed.body!.getReader()
  source.enqueue(bytes('data: {"model":"openrouter/auto-code"}\n\n'))
  await reader.read()
  await reader.cancel('stop')
  assert.deepEqual(events, [])
})

test('keeps the observation and clears activity on stream failure', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const { events, observed } = track(new Response(body, { headers }))
  const reader = observed.body!.getReader()
  source.enqueue(bytes('data: {"model":"vendor/actual"}\n\n'))
  await reader.read()
  const failure = new Error('fixture disconnect')
  source.error(failure)
  await assert.rejects(reader.read(), error => error === failure)
  assert.deepEqual(events, ['vendor/actual', 'end'])
})

test('a stream failure before any resolved model counts nothing', async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const { events, observed } = track(new Response(body, { headers }))
  const reader = observed.body!.getReader()
  source.enqueue(bytes('data: {"model":"openrouter/auto"}\n\n'))
  await reader.read()
  const failure = new Error('fixture disconnect')
  source.error(failure)
  await assert.rejects(reader.read(), error => error === failure)
  assert.deepEqual(events, [])
})

test('counts separate JSON responses, clears activity on completion, and ignores unsuccessful responses', async () => {
  const events: string[] = []
  for (const status of [200, 500, 200]) {
    const original = Response.json({ model: 'vendor/actual' }, { status })
    const observed = observeResponse(original, id => events.push(id), () => events.push('end'), () => events.push('unknown'))
    assert.deepEqual(await observed.json(), { model: 'vendor/actual' })
    assert.equal(observed.status, status)
  }
  assert.deepEqual(events, ['vendor/actual', 'end', 'vendor/actual', 'end'])
})

test('non-2xx responses count nothing, even without a model, and are returned unchanged', async () => {
  for (const status of [429, 500]) {
    const sse = new Response('data: {"model":"openrouter/auto"}\n\n', { status, headers })
    const json = Response.json({ error: 'nope' }, { status })
    const empty = new Response(null, { status })
    for (const original of [sse, json, empty]) {
      const { events, observed } = track(original)
      assert.equal(observed, original)
      await observed.text()
      assert.deepEqual(events, [])
    }
  }
})

test('a 2xx SSE stream with only alias frames counts unknown once at EOF', async () => {
  const payload = 'data: {"model":"openrouter/auto-code"}\n\ndata: {"model":"openrouter/auto-code"}\n\ndata: [DONE]\n\n'
  const { events, observed } = track(new Response(payload, { headers }))
  assert.equal(await observed.text(), payload)
  assert.deepEqual(events, ['unknown'])
})

test('a 2xx JSON body without a model counts unknown', async () => {
  const { events, observed } = track(Response.json({ choices: [] }))
  assert.deepEqual(await observed.json(), { choices: [] })
  assert.deepEqual(events, ['unknown'])
})

test('a 2xx response with an empty body counts unknown once', async () => {
  for (const body of [null, '']) {
    const { events, observed } = track(new Response(body, { status: 200, headers }))
    assert.equal(await observed.text(), '')
    assert.deepEqual(events, ['unknown'])
  }
})

test('passes unsupported content types through unparsed and counts them unknown', async () => {
  for (const contentType of ['text/plain', undefined]) {
    const original = new Response('{"model":"vendor/actual"}', {
      status: 200,
      headers: contentType ? { 'content-type': contentType, 'x-fixture': '1' } : { 'x-fixture': '1' },
    })
    const { events, observed } = track(original)
    assert.equal(observed.status, 200)
    assert.equal(observed.headers.get('x-fixture'), '1')
    assert.deepEqual(new Uint8Array(await observed.arrayBuffer()), bytes('{"model":"vendor/actual"}'))
    assert.deepEqual(events, ['unknown'])
  }
})

test('treats every openrouter/* model as an alias and filters malformed IDs', async () => {
  const payload = [
    'data: {"model":"no-slash"}\n\n',
    'data: {"model":"bad model/name"}\n\n',
    `data: {"model":"vendor/${'x'.repeat(260)}"}\n\n`,
    'data: {"model":"openrouter/auto-code"}\n\n',
    'data: {"model":"openrouter/auto"}\n\n',
    'data: {"model":"openrouter/free"}\n\n',
    'data: {"model":"OpenRouter/whatever"}\n\n',
    'data: {"model":"openrouter/some-new-router"}\n\n',
    'data: {"model":"x-ai/grok-4.7"}\n\n',
  ].join('')
  const { events, observed } = track(new Response(payload, { headers }))
  assert.equal(await observed.text(), payload)
  assert.deepEqual(events, ['x-ai/grok-4.7', 'end'])
})

test('reports concrete models whose name looks like an alias, including echoed requests', async () => {
  for (const model of ['custom/free', 'x-ai/grok-4.7']) {
    const { events, observed } = track(Response.json({ model }))
    await observed.text()
    assert.deepEqual(events, [model, 'end'])
  }
})

test('drops oversized SSE frames and recovers on the next valid frame', async () => {
  const huge = 'x'.repeat(270 * 1024)
  const payload = `data: {"pad":"${huge}"}\ndata: {"model":"vendor/ignored"}\n\ndata: {"model":"vendor/recovered"}\n\n`
  const sse = track(new Response(payload, { headers }))
  assert.equal(await sse.observed.text(), payload)
  assert.deepEqual(sse.events, ['vendor/recovered', 'end'])

  const hugeJson = JSON.stringify({ model: 'vendor/ignored', pad: huge })
  const json = track(new Response(hugeJson, { headers: { 'content-type': 'application/json' } }))
  assert.equal(await json.observed.text(), hugeJson)
  assert.deepEqual(json.events, ['unknown'])
})

test('an oversized SSE frame with no later model counts unknown', async () => {
  const payload = `data: {"model":"vendor/ignored","pad":"${'x'.repeat(270 * 1024)}"}\n\n`
  const { events, observed } = track(new Response(payload, { headers }))
  assert.equal(await observed.text(), payload)
  assert.deepEqual(events, ['unknown'])
})

test('isolates observer callback errors from the provider stream', async () => {
  const boom = (name: string) => () => { throw new Error(`${name} boom`) }
  for (const payload of ['data: {"model":"vendor/actual"}\n\n', 'data: {"model":"openrouter/auto"}\n\n']) {
    const observed = observeResponse(new Response(payload, { headers }), boom('observer'), boom('ended'), boom('unidentified'))
    assert.equal(await observed.text(), payload)
  }
  const empty = observeResponse(new Response(null, { status: 200 }), boom('observer'), boom('ended'), boom('unidentified'))
  assert.equal(await empty.text(), '')
})
