const assert = require('node:assert/strict')
const test = require('node:test')
const { SESSION_VERSION, deserializeSession, serializeSession } = require('../js/util/sessionState.js')
const TabList = require('../js/tabState/tab.js')

test('a legacy session flattens all groups without saving private tabs', function () {
  const work = { id: '1', url: 'https://work.example/', lastActivity: 2, selected: true }
  const personal = { id: '2', url: 'https://personal.example/', lastActivity: 3, selected: true }
  const closed = { id: '3', url: 'https://closed.example/' }
  const privateTab = { id: '4', url: 'https://private.example/', private: true, lastActivity: 5 }
  const [restored] = deserializeSession({
    version: 2,
    state: {
      tasks: [
        { tabs: [work, privateTab], tabHistory: { stack: [closed] } },
        { tabs: [personal] }
      ]
    }
  })
  assert.deepEqual(restored.tabs.map(tab => tab.id), ['1', '2'])
  assert.deepEqual(restored.tabs.filter(tab => tab.selected).map(tab => tab.id), ['2'])
  assert.deepEqual(restored.closedTabs, [closed])
})

test('new sessions preserve independent browser windows and never persist private tabs', function () {
  const first = { id: '1', url: 'https://one.example/', selected: true }
  const second = { id: '2', url: 'https://two.example/', selected: true }
  const secret = { id: '3', url: 'https://private.example/', private: true }
  const serialized = serializeSession([
    { tabs: [first, secret], closedTabs: [] },
    { tabs: [second], closedTabs: [secret] }
  ])
  assert.equal(serialized.version, SESSION_VERSION)
  assert.deepEqual(deserializeSession(serialized), [
    { tabs: [first], closedTabs: [] },
    { tabs: [second], closedTabs: [] }
  ])
})

test('closing a tab records it only in its own window, except for moved tabs', function () {
  const first = new TabList()
  const second = new TabList()
  const id = first.add({ url: 'https://one.example/' })
  first.setSelected(id)
  second.add({ url: 'https://two.example/' })

  first.destroy(id, { remember: false })
  assert.equal(first.getSelected(), null)
  assert.equal(first.tabHistory.pop(), undefined)
  assert.equal(second.count(), 1)

  const regular = first.add({ url: 'https://recent.example/' })
  first.destroy(regular)
  assert.equal(first.tabHistory.pop().id, regular)
  assert.equal(second.tabHistory.pop(), undefined)
})
