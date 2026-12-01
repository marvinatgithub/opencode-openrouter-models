import { Plugin } from '@opencode/plugin'
import { observeResponse } from './capture.ts'
import { createLedger, unknownModelID } from './ledger.ts'
import { Models } from './rpc.ts'

export default Plugin.define({
  // Keep the storage namespace stable when the package or folder is renamed.
  id: 'openrouter-models',
  async setup(ctx) {
    let disposed = false
    const ledger = createLedger(snapshot => {
      if (disposed) return
      void registration.events.emit('updated', snapshot).catch(() => {})
    }, ctx.storage)
    const registration = await ctx.rpc.register(Models, {
      get: input => ledger.getAsync((input as { sessionID: string }).sessionID),
    })
    let hook
    try {
      hook = await ctx.session.hook('http.response', event => {
        // Title and generate (including /btw) calls are not counted.
        if (disposed || (event.kind !== 'primary' && event.kind !== 'compaction')) return
        let end: (() => void) | undefined
        event.response = observeResponse(event.response,
          model => {
            if (!disposed) end = ledger.observe(event.sessionID, model)
          },
          () => end?.(),
          () => {
            if (!disposed) ledger.record(event.sessionID, unknownModelID)
          },
        )
      }, { providerID: 'openrouter' })
    } catch (error) {
      disposed = true
      await registration.dispose()
      throw error
    }
    return async () => {
      disposed = true
      await hook.dispose()
      await ledger.flush()
      await registration.dispose()
    }
  },
})
