import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createLedger, modelLabel } from '../src/ledger.ts'

test('separate responses count independently and activity lasts until both end', () => {
  const ledger = createLedger()
  const stopFirst = ledger.observe('one', 'vendor/model')
  const stopSecond = ledger.observe('one', 'vendor/model')
  const stopOther = ledger.observe('two', 'other/model')
  stopFirst()
  assert.deepEqual(ledger.get('one').models, [{ id: 'vendor/model', count: 2, active: true }])
  stopSecond()
  stopSecond()
  assert.deepEqual(ledger.get('one').models, [{ id: 'vendor/model', count: 2, active: false }])
  assert.deepEqual(ledger.get('two').models, [{ id: 'other/model', count: 1, active: true }])
  stopOther()
})

test('sorts rows by descending count then label then full ID and strips provider prefixes for display', () => {
  const ledger = createLedger()
  ledger.observe('s', 'a/zeta')()
  ledger.observe('s', 'b/same')()
  ledger.observe('s', 'a/same')()
  ledger.observe('s', 'c/beta')()
  ledger.observe('s', 'c/beta')()
  assert.deepEqual(ledger.get('s').models.map(m => [m.id, modelLabel(m.id), m.count]), [
    ['c/beta', 'beta', 2],
    ['a/same', 'same', 1],
    ['b/same', 'same', 1],
    ['a/zeta', 'zeta', 1],
  ])
})
