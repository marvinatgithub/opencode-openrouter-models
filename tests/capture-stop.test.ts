import assert from 'node:assert/strict'
import { test } from 'node:test'
import { observeResponse } from '../src/capture.ts'

test('stopping after capture retains the count and ends streaming once', async () => {
  const chunk = new TextEncoder().encode('data: {"model":"vendor/actual"}\n\n')
  const counts: string[] = []
  let active = 0
  let cancelReason: unknown
  const body = new ReadableStream({
    start(controller) { controller.enqueue(chunk) },
    cancel(reason) { cancelReason = reason },
  })
  const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } })
  const reader = observeResponse(response, model => {
    counts.push(model)
    active++
  }, () => { active-- }, () => { counts.push('unknown') }).body!.getReader()
  await reader.read()
  assert.equal(active, 1)
  await reader.cancel('stop')
  assert.deepEqual(counts, ['vendor/actual'])
  assert.equal(active, 0)
  assert.equal(cancelReason, 'stop')
})
