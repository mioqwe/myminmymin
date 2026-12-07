const assert = require('node:assert/strict')
const test = require('node:test')
const { getSearchTerms, matchesTab } = require('../js/util/tabSearch.js')
const { userKeyMap } = require('../js/util/keyMap.js')

test('a blank query includes tabs with or without a URL', function () {
  const terms = getSearchTerms('  ')
  assert(matchesTab(terms, { title: '', url: '' }, null))
  assert(matchesTab(terms, { title: 'Min', url: 'https://minbrowser.org/' }))
})

test('all terms can match across the title and URL', function () {
  const tab = { title: 'Quarterly report', url: 'https://example.org/reports' }
  assert(matchesTab(getSearchTerms('  REPORT\tExample '), tab))
  assert(!matchesTab(getSearchTerms('report missing'), tab))
})

test('Search tabs has a default shortcut and accepts a settings override', function () {
  assert.equal(userKeyMap().searchTabs, 'shift+mod+a')
  assert.equal(userKeyMap({ searchTabs: 'shift+mod+y' }).searchTabs, 'shift+mod+y')
})
