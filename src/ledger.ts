export type Snapshot = {
  sessionID: string
  epoch: string
  revision: number
  models: { id: string; count: number; active: boolean }[]
}

export interface Storage {
  get(key: string): Promise<unknown>
  set(key: string, value: Record<string, number>): Promise<void>
}

/** Reserved row for eligible responses that never reported a resolved model. */
export const unknownModelID = 'openrouter/unknown'

export const modelLabel = (id: string) => id.slice(id.indexOf('/') + 1)

const sortModels = (models: Snapshot['models']) =>
  models.sort((a, b) => b.count - a.count || modelLabel(a.id).localeCompare(modelLabel(b.id)) || a.id.localeCompare(b.id))

export function aggregateSnapshots(snapshots: Iterable<Snapshot | undefined>): Snapshot['models'] {
  const byID = new Map<string, { count: number; active: boolean }>()
  for (const snapshot of snapshots) {
    if (!snapshot) continue
    for (const model of snapshot.models) {
      const existing = byID.get(model.id)
      if (existing) {
        existing.count += model.count
        existing.active = existing.active || model.active
      } else {
        byID.set(model.id, { count: model.count, active: model.active })
      }
    }
  }
  return sortModels([...byID].map(([id, { count, active }]) => ({ id, count, active })))
}

export function mergeSnapshot(
  sessionID: string,
  previous: Snapshot | undefined,
  next: Snapshot,
): Snapshot | undefined {
  if (next.sessionID !== sessionID) return previous
  if (previous && previous.epoch === next.epoch && previous.revision >= next.revision) return previous
  return next
}

const storageKey = (sessionID: string) => `sessions/${sessionID}`

function parseCounts(raw: unknown): Map<string, number> {
  const out = new Map<string, number>()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [id, value] of Object.entries(raw)) {
    if (id.length <= 256 && /^[\w.-]+\/[\w.:-]+$/.test(id) &&
        typeof value === 'number' && Number.isInteger(value) && value > 0) {
      out.set(id, value)
    }
  }
  return out
}

export function createLedger(
  updated: (snapshot: Snapshot) => void = () => {},
  storage?: Storage,
) {
  type SessionState = {
    revision: number
    models: Map<string, { count: number; open: number }>
    loaded: boolean
    loading?: Promise<void>
    writeChain: Promise<void>
  }
  const epoch = crypto.randomUUID()
  const sessions = new Map<string, SessionState>()

  const ensure = (sessionID: string): SessionState => {
    let session = sessions.get(sessionID)
    if (!session) {
      session = { revision: 0, models: new Map(), loaded: !storage, writeChain: Promise.resolve() }
      sessions.set(sessionID, session)
    }
    return session
  }

  const get = (sessionID: string): Snapshot => {
    const session = sessions.get(sessionID)
    return {
      sessionID,
      epoch,
      revision: session?.revision ?? 0,
      models: sortModels([...(session?.models ?? [])]
        .map(([id, { count, open }]) => ({ id, count, active: open > 0 }))),
    }
  }

  const load = (sessionID: string, session: SessionState): Promise<void> => {
    if (session.loaded || !storage) return Promise.resolve()
    if (session.loading) return session.loading
    const pending = storage.get(storageKey(sessionID))
      .then(raw => {
        const persisted = parseCounts(raw)
        let merged = false
        for (const [id, count] of persisted) {
          const existing = session.models.get(id)
          if (existing) existing.count += count
          else session.models.set(id, { count, open: 0 })
          merged = true
        }
        session.loaded = true
        if (merged) {
          session.revision++
          updated(get(sessionID))
        }
      })
      .catch(() => {})
      .finally(() => {
        if (session.loading === pending) session.loading = undefined
      })
    session.loading = pending
    return pending
  }

  const persist = (sessionID: string, session: SessionState) => {
    if (!storage) return
    const run = async () => {
      if (!session.loaded) await load(sessionID, session)
      // Do not overwrite persisted totals if hydration failed.
      if (!session.loaded) return
      const payload: Record<string, number> = {}
      for (const [id, { count }] of session.models) payload[id] = count
      await storage.set(storageKey(sessionID), payload)
    }
    session.writeChain = session.writeChain.then(run, run).catch(() => {})
  }

  const increment = (sessionID: string, modelID: string) => {
    const session = ensure(sessionID)
    void load(sessionID, session)
    let model = session.models.get(modelID)
    if (!model) {
      model = { count: 0, open: 0 }
      session.models.set(modelID, model)
    }
    model.count++
    return { session, model }
  }

  return {
    get,
    async getAsync(sessionID: string): Promise<Snapshot> {
      const session = ensure(sessionID)
      await load(sessionID, session)
      const snapshot = get(sessionID)
      if (session.models.size === 0 && !session.loading) sessions.delete(sessionID)
      return snapshot
    },
    observe(sessionID: string, modelID: string) {
      const { session, model } = increment(sessionID, modelID)
      const publish = () => {
        session.revision++
        updated(get(sessionID))
      }
      model.open++
      publish()
      persist(sessionID, session)
      let active = true
      return () => {
        if (!active) return
        active = false
        model.open--
        if (model.open === 0) publish()
      }
    },
    /** Counts a finished response without marking the row active. */
    record(sessionID: string, modelID: string) {
      const { session } = increment(sessionID, modelID)
      session.revision++
      updated(get(sessionID))
      persist(sessionID, session)
    },
    async flush() {
      await Promise.all([...sessions.values()].map(s => s.writeChain))
    },
  }
}
