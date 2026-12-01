const maxFrame = 256 * 1024
const maxModelLength = 256

function isResolvedModel(id: string): boolean {
  return id.length <= maxModelLength && /^[\w.-]+\/[\w.:-]+$/.test(id) &&
    id.slice(0, id.indexOf('/')).toLowerCase() !== 'openrouter'
}

function modelFromJSON(text: string): string | undefined {
  try {
    const model: unknown = JSON.parse(text)?.model
    if (typeof model === 'string' && isResolvedModel(model)) return model
  } catch { /* Non-JSON SSE events carry no model. */ }
}

const notify = (callback: () => void) => {
  try { callback() } catch { /* Observation must not fail the provider stream. */ }
}

/**
 * Passes a provider response through unchanged while reporting what it said about its model.
 * For a 2xx response, exactly one of these happens:
 * - `observed` fires once, for the first resolved model. `ended` follows when the stream ends.
 * - `unidentified` fires once, when the stream reaches EOF (or has no body) without a resolved model.
 * - nothing fires, if the stream is cancelled or fails before a resolved model.
 * Non-2xx responses are returned as is and report nothing.
 */
export function observeResponse(
  response: Response,
  observed: (model: string) => void,
  ended: () => void,
  unidentified: () => void,
): Response {
  if (!response.ok) return response
  if (!response.body) {
    notify(unidentified)
    return response
  }
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const sse = type === 'text/event-stream'
  const json = type === 'application/json'
  // Other content types pass through unparsed and can only end unidentified.
  const parsed = sse || json

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let line = '', frame = ''
  let skipLF = false, lineStarted = false, oversized = false, found = false, finished = false
  const inspect = (text: string) => {
    const model = modelFromJSON(text)
    if (!model) return
    found = true
    frame = line = ''
    notify(() => observed(model))
  }
  const appendLine = (chunk: string) => {
    if (!chunk) return
    lineStarted = true
    if (oversized) return
    if (line.length + frame.length + chunk.length > maxFrame) {
      oversized = true
      frame = line = ''
      return
    }
    line += chunk
  }
  const flushLine = () => {
    if (!lineStarted) {
      if (!oversized) inspect(frame)
      frame = ''
      oversized = false
      return
    }
    if (!oversized && line.startsWith('data:')) {
      const data = line.slice(5).replace(/^ /, '')
      if (frame.length + data.length + 1 > maxFrame) {
        oversized = true
        frame = ''
      } else {
        frame += data + '\n'
      }
    }
    line = ''
    lineStarted = false
  }
  const scan = (text: string) => {
    if (json) {
      if (!oversized && frame.length + text.length > maxFrame) {
        oversized = true
        frame = ''
      }
      if (!oversized) frame += text
      return
    }
    let start = 0
    if (skipLF) {
      skipLF = false
      if (text[0] === '\n') start = 1
    }
    while (start < text.length && !found) {
      const lf = text.indexOf('\n', start)
      const cr = text.indexOf('\r', start)
      let end = -1
      if (lf !== -1 && cr !== -1) end = Math.min(lf, cr)
      else end = lf !== -1 ? lf : cr
      if (end === -1) {
        appendLine(text.slice(start))
        break
      }
      appendLine(text.slice(start, end))
      flushLine()
      if (text[end] === '\r') {
        if (end + 1 < text.length && text[end + 1] === '\n') start = end + 2
        else {
          if (end + 1 === text.length) skipLF = true
          start = end + 1
        }
      } else {
        start = end + 1
      }
    }
  }
  const finish = (eof: boolean) => {
    if (finished) return
    finished = true
    if (found) notify(ended)
    else if (eof) notify(unidentified)
  }

  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (finished) return
        if (done) {
          if (json && !oversized) {
            scan(decoder.decode())
            if (!oversized) inspect(frame)
          }
          finish(true)
          controller.close()
        } else {
          if (parsed && !found) scan(decoder.decode(value, { stream: true }))
          controller.enqueue(value)
        }
      } catch (error) {
        finish(false)
        controller.error(error)
      }
    },
    cancel(reason) {
      finish(false)
      return reader.cancel(reason)
    },
  }, { highWaterMark: 0 }), response)
}
