/** @jsxImportSource @opentui/solid */
import { Plugin } from '@opencode/plugin/tui'
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { modelLabel, type Snapshot } from './ledger.ts'
import { Models } from './rpc.ts'
import { createSidebarSync } from './sidebar-sync.ts'

const updatedEventType = `rpc.${Models.id}.updated`

export default Plugin.define({
  // Keep the saved sidebar setting under the existing TUI plugin ID.
  id: 'openrouter-models-tui',
  setup(context) {
    const [settings, update] = context.storage.store('sidebar', { initial: { expanded: true } })
    function Sidebar(props: { sessionID: string }) {
      const [rows, setRows] = createSignal<Snapshot['models']>([])
      const directories = createMemo(() => {
        const sessionID = props.sessionID
        const session = context.data.session.get(sessionID)
        const ids = session?.parentID ? [sessionID] : [sessionID, ...context.data.session.family(sessionID)]
        return new Map(ids.map(id => [id, context.data.session.get(id)?.location.directory]))
      })

      createEffect(on(() => props.sessionID, () => {
        setRows([])
        const sync = createSidebarSync(
          async (input, options) => await context.client.rpc(Models).get(input, options) as Snapshot,
          setRows,
        )
        const offListen = context.data.listen(({ details }) => {
          if (details.type !== updatedEventType) return
          const event = details as { data?: unknown; location?: { directory: string } }
          if (event.data) sync.update(event.data as Snapshot, event.location?.directory)
        })
        const offConnected = context.data.on('server.connected', sync.refresh)
        const offPlugin = context.data.on('plugin.updated', sync.refresh)
        createEffect(() => sync.setTargets(directories()))
        onCleanup(() => {
          sync.dispose()
          offListen()
          offConnected()
          offPlugin()
        })
      }))
      return (
        <Show when={context.ui.model.current()?.providerID === 'openrouter'}>
          <box>
            <box
              flexDirection="row"
              gap={1}
              onMouseDown={() => {
                void update(draft => { draft.expanded = !draft.expanded }).catch(() => {})
              }}
            >
              <text fg={context.theme.text.base}>{settings.expanded ? '▼' : '▶'}</text>
              <text fg={context.theme.text.base}>
                <b>Models</b>
              </text>
            </box>
            <Show when={settings.expanded}>
              <For each={rows()}>
                {model => (
                  <box flexDirection="row" gap={1} minWidth={0}>
                    <text
                      flexShrink={0}
                      style={{ fg: model.active ? context.theme.text.feedback.success.base : context.theme.text.muted }}
                    >
                      •
                    </text>
                    <text fg={context.theme.text.base} wrapMode="none" truncate flexGrow={1} flexShrink={1} minWidth={0}>
                      <b>{modelLabel(model.id)}</b>
                    </text>
                    <text fg={context.theme.text.muted} wrapMode="none" flexShrink={0}>
                      {String(model.count)}
                    </text>
                  </box>
                )}
              </For>
            </Show>
          </box>
        </Show>
      )
    }
    return context.ui.slot({ append: 'sidebar.content', render: input => <Sidebar sessionID={input.sessionID} /> })
  },
})
