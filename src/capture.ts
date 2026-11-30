const maxFrame = 256 * 1024
const maxModelLength = 256

function modelFromJSON(text: string, requested: string): string | undefined {
  try {
    const model: unknown = JSON.parse(text)?.model
    if (typeof model === 'string' && model.length <= maxModelLength &&
        /^[\w.-]+\/[\w.:-]+$/.test(model) &&
        !/^openrouter\/(?:auto(?:-code|-beta)?|free|latest)$/i.test(model)) {
      // An echoed alias may also be configured under a different provider namespace.
      if (model === requested && /\/(?:auto(?:-code|-beta)?|free|latest)$/i.test(requested)) return
      return model
    }
  } catch { /* Non-JSON SSE events carry no model. */ }
}

export function observeResponse(
  response: Response,
  requested: string,
  observed: (model: string) => void,
  ended: () => void,
): Response {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const sse = type === 'text/event-stream'
  if (!response.ok || !response.body || (!sse && type !== 'application/json')) return response

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let line = '', frame = ''
  let skipLF = false, lineStarted = false, oversized = false, found = false, finished = false
  const notify = (callback: () => void) => {
    try { callback() } catch { /* Observation must not fail the provider stream. */ }
  }
  const inspect = (text: string) => {
    const model = modelFromJSON(text, requested)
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
    if (!sse) {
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
  const finish = () => {
    if (finished) return
    finished = true
    if (found) notify(ended)
  }

  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (finished) return
        if (done) {
          if (!sse && !oversized) {
            scan(decoder.decode())
            if (!oversized) inspect(frame)
          }
          finish()
          controller.close()
        } else {
          if (!found) scan(decoder.decode(value, { stream: true }))
          controller.enqueue(value)
        }
      } catch (error) {
        finish()
        controller.error(error)
      }
    },
    cancel(reason) {
      finish()
      return reader.cancel(reason)
    },
  }, { highWaterMark: 0 }), response)
}
