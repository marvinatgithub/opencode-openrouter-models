import { Rpc } from '@opencode/plugin/rpc'

const snapshot = {
  type: 'object', required: ['sessionID', 'epoch', 'revision', 'models'], additionalProperties: false,
  properties: {
    sessionID: { type: 'string', minLength: 1, maxLength: 256 },
    epoch: { type: 'string', minLength: 1, maxLength: 256 },
    revision: { type: 'integer', minimum: 0 },
    models: { type: 'array', items: {
      type: 'object', required: ['id', 'count', 'active'], additionalProperties: false,
      properties: {
        id: { type: 'string', minLength: 1, maxLength: 256 },
        count: { type: 'integer', minimum: 1 },
        active: { type: 'boolean' },
      },
    } },
  },
} as const

export const Models = Rpc.define({
  // Keep the RPC address stable independently of the package name.
  id: 'openrouter-models',
  methods: { get: {
    input: {
      type: 'object',
      required: ['sessionID'],
      additionalProperties: false,
      properties: { sessionID: { type: 'string', minLength: 1, maxLength: 256 } },
    },
    output: snapshot,
  } },
  events: { updated: { schema: snapshot } },
})
