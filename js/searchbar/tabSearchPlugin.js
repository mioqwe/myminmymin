const { ipcRenderer } = require('electron')

const browserUI = require('browserUI.js')
const focusMode = require('focusMode.js')
const modalMode = require('modalMode.js')
const tabEditor = require('navbar/tabEditor.js')
const searchbar = require('searchbar/searchbar.js')
const searchbarPlugins = require('searchbar/searchbarPlugins.js')
const windowSync = require('tabState/windowSync.js')
const urlParser = require('util/urlParser.js')
const { getSearchTerms, matchesTab } = require('util/tabSearch.js')

const pluginName = 'tabs'

function showResults (query) {
  searchbarPlugins.reset(pluginName)

  const currentTabId = tabs.getSelected()
  const terms = getSearchTerms(query)
  const results = []

  function addMatches (openTabs, ownerWindowId) {
    for (const tab of openTabs) {
      const url = urlParser.getSourceURL(tab.url)
      const title = tab.title || urlParser.basicURL(url) || l('newTabLabel')
      if (matchesTab(terms, { title, url })) {
        results.push({ tab, title, url, ownerWindowId, isCurrent: !ownerWindowId && tab.id === currentTabId })
      }
    }
  }

  addMatches(tabs.get())
  if (!focusMode.enabled()) {
    windowSync.getOtherWindows().forEach(window => addMatches(window.tabs, window.id))
  }

  if (results.length === 0) {
    searchbarPlugins.addHeading(pluginName, { text: l('tabSearchNoResults') })
    return
  }

  results.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || b.tab.lastActivity - a.tab.lastActivity)

  results.forEach(function ({ tab, title, url, ownerWindowId, isCurrent }, index) {
    searchbarPlugins.addResult(pluginName, {
      title,
      secondaryText: [isCurrent ? l('tabSearchCurrentTab') : ownerWindowId && l('tabSearchOtherWindow'), urlParser.basicURL(url)].filter(Boolean).join(' · '),
      icon: tab.private ? 'carbon:view-off' : 'carbon:arrow-up-right',
      fakeFocus: index === 0,
      button: !focusMode.enabled() && {
        icon: 'carbon:close',
        label: l('tabSearchCloseTab'),
        fn: function () {
          if (searchbar.associatedInput) {
            searchbar.associatedInput.focus({ preventScroll: true })
          }
          if (ownerWindowId) {
            ipcRenderer.send('close-tab-in-window', ownerWindowId, tab.id)
          } else {
            browserUI.closeTab(tab.id, { keepEditorOpen: true })
          }
        }
      },
      click: function () {
        if (modalMode.enabled()) {
          return
        }
        if (ownerWindowId) {
          if (!focusMode.enabled()) {
            tabEditor.hide()
            ipcRenderer.send('switch-to-tab-in-window', ownerWindowId, tab.id)
          }
        } else if (tabs.has(tab.id)) {
          browserUI.switchToTab(tab.id)
        }
      }
    })
  })
}

function refreshOpenResults () {
  if (!tabEditor.isTabSearchOpen()) return

  const scrollTop = searchbar.el.scrollTop
  const input = searchbar.associatedInput
  if (searchbar.el.contains(document.activeElement)) {
    input.focus({ preventScroll: true })
  }
  searchbar.showResults(input.value)
  searchbar.el.scrollTop = scrollTop
}

function initialize () {
  searchbarPlugins.register(pluginName, {
    index: 0,
    trigger: (text, input) => input?.dataset.searchbarScope === pluginName,
    showResults
  })

  tabs.on('tab-destroyed', refreshOpenResults)
  windowSync.onOtherWindowsChanged(refreshOpenResults)

  ipcRenderer.on('close-tab-from-search', function (e, tabId) {
    if (!modalMode.enabled()) {
      browserUI.closeTab(tabId, { keepEditorOpen: tabEditor.isTabSearchOpen() })
    }
  })

  ipcRenderer.on('select-tab-from-search', function (e, tabId) {
    if (!modalMode.enabled() && tabs.has(tabId)) {
      browserUI.switchToTab(tabId)
    }
  })
}

module.exports = { initialize }
