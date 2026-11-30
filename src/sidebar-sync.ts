import { aggregateSnapshots, mergeSnapshot, type Snapshot } from './ledger.ts'

type Target = {
  directory: string
  controller?: AbortController
  snapshot?: Snapshot
}

type GetSnapshot = (
  input: { sessionID: string },
  options: { location: { directory: string }; signal: AbortSignal },
) => Promise<Snapshot>

export function createSidebarSync(get: GetSnapshot, setRows: (rows: Snapshot['models']) => void) {
  const targets = new Map<string, Target>()
  const publish = () => setRows(aggregateSnapshots(Array.from(targets.values(), target => target.snapshot)))
  const apply = (sessionID: string, target: Target, next: Snapshot) => {
    const merged = mergeSnapshot(sessionID, target.snapshot, next)
    if (merged === target.snapshot) return
    target.snapshot = merged
    publish()
  }
  const fetchOne = (sessionID: string, target: Target) => {
    target.controller?.abort()
    const controller = new AbortController()
    target.controller = controller
    void get({ sessionID }, { location: { directory: target.directory }, signal: controller.signal })
      .then(next => {
        if (!controller.signal.aborted) apply(sessionID, target, next)
      })
      .catch(() => {})
  }

  return {
    setTargets(directories: ReadonlyMap<string, string | undefined>) {
      let removedSnapshot = false
      for (const [id, target] of targets) {
        if (directories.get(id) === target.directory) continue
        target.controller?.abort()
        targets.delete(id)
        if (target.snapshot) removedSnapshot = true
      }
      if (removedSnapshot) publish()
      for (const [id, directory] of directories) {
        // Unknown metadata must not send the request to the default location.
        if (!directory || targets.has(id)) continue
        const target = { directory }
        targets.set(id, target)
        fetchOne(id, target)
      }
    },
    refresh() {
      for (const [id, target] of targets) fetchOne(id, target)
    },
    update(next: Snapshot, directory: string | undefined) {
      const target = targets.get(next.sessionID)
      if (target && target.directory === directory) apply(next.sessionID, target, next)
    },
    dispose() {
      for (const target of targets.values()) target.controller?.abort()
      targets.clear()
    },
  }
}
