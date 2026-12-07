var statistics = require('js/statistics.js')
var searchEngine = require('js/util/searchEngine.js')
var urlParser = require('js/util/urlParser.js')

/* common actions that affect different parts of the UI (webviews, tabstrip, etc) */

var settings = require('util/settings/settings.js')
var webviews = require('webviews.js')
var focusMode = require('focusMode.js')
var tabBar = require('navbar/tabBar.js')
var tabEditor = require('navbar/tabEditor.js')
var searchbar = require('searchbar/searchbar.js')

/* creates a new tab */

/*
options
  options.enterEditMode - whether to enter editing mode when the tab is created. Defaults to true.
  options.openInBackground - whether to open the tab without switching to it. Defaults to false.
*/
function addTab (tabId = tabs.add(), options = {}) {
  /*
  adding a new tab should destroy the current one if either:
  * The current tab is an empty, non-private tab, and the new tab is private
  * The current tab is empty, and the new tab has a URL
  */

  const currentId = tabs.getSelected()
  const currentTab = currentId && tabs.get(currentId)
  if (!options.openInBackground && currentTab && currentId !== tabId && !currentTab.url && ((!currentTab.private && tabs.get(tabId).private) || tabs.get(tabId).url)) {
    destroyTab(currentId)
  }

  tabBar.addTab(tabId)
  webviews.add(tabId)

  if (!options.openInBackground) {
    switchToTab(tabId, {
      focusWebview: !options.keepEditorOpen && options.enterEditMode === false,
      keepEditorOpen: options.keepEditorOpen
    })
    if (options.enterEditMode !== false && !options.keepEditorOpen) {
      tabEditor.show(tabId)
    }
  } else {
    tabBar.getTab(tabId).scrollIntoView()
  }
}

function moveTabLeft (tabId = tabs.getSelected()) {
  tabs.moveBy(tabId, -1)
  tabBar.updateAll()
}

function moveTabRight (tabId = tabs.getSelected()) {
  tabs.moveBy(tabId, 1)
  tabBar.updateAll()
}

/* destroys the webview and tab element for a tab */
function destroyTab (id, { moved = false } = {}) {
  tabBar.removeTab(id)
  webviews.destroy(id, { moved })
  tabs.destroy(id, { remember: !moved })
}

/* destroys a tab, and either switches to the next tab or creates a new one */

function closeTab (tabId, { moved = false, keepEditorOpen = false } = {}) {
  if (!tabs.has(tabId)) {
    return
  }

  /* disabled in focus mode */
  if (!moved && focusMode.enabled()) {
    focusMode.warn()
    return
  }

  if (tabId === tabs.getSelected()) {
    var currentIndex = tabs.getIndex(tabs.getSelected())
    var nextTab =
    tabs.getAtIndex(currentIndex - 1) || tabs.getAtIndex(currentIndex + 1)

    destroyTab(tabId, { moved })

    if (nextTab) {
      switchToTab(nextTab.id, { focusWebview: !keepEditorOpen, keepEditorOpen })
    } else {
      addTab(undefined, { keepEditorOpen })
    }
  } else {
    destroyTab(tabId, { moved })
  }
}

function setWindowTitle () {
  const id = tabs.getSelected()
  const tab = id && tabs.get(id)

  const truncateString = (str, len) => {
    if (str.length > len) {
      return str.substring(0, len) + '...'
    } else {
      return str
    }
  }

  const title = [
    truncateString(tab?.title || '', 100),
    'Min'
  ].filter(str => !!str).join(' | ')

  if (document.title !== title) {
    document.title = title
    ipc.send('set-window-title', title)
  }
}

tabs.on('tab-selected', setWindowTitle)

tabs.on('tab-updated', function (id, key) {
  if (key === 'title' && id === tabs.getSelected()) {
    setWindowTitle()
  }
})

/* switches to a tab - update the webview, state, tabstrip, etc. */

function switchToTab (id, options) {
  options = options || {}

  tabs.setSelected(id)
  tabBar.setActiveTab(id)
  webviews.setSelected(id, {
    focus: options.focusWebview !== false
  })

  if (!options.keepEditorOpen) {
    tabEditor.hide()
  }

  if (!tabs.get(id).url) {
    document.body.classList.add('is-ntp')
  } else {
    document.body.classList.remove('is-ntp')
  }
}

tabs.on('tab-updated', function (id, key) {
  if (id === tabs.getSelected() && key === 'url') {
    document.body.classList.toggle('is-ntp', !tabs.get(id).url)
  }
})

webviews.bindEvent('did-create-popup', function (tabId, popupId, initialURL) {
  var popupTab = tabs.add({
    // in most cases, initialURL will be overwritten once the popup loads, but if the URL is a downloaded file, it will remain the same
    url: initialURL,
    private: tabs.get(tabId).private
  })
  tabBar.addTab(popupTab)
  webviews.add(popupTab, popupId)
  switchToTab(popupTab)
})

webviews.bindEvent('new-tab', function (tabId, url, openInForeground) {
  var newTab = tabs.add({
    url: url,
    private: tabs.get(tabId).private // inherit private status from the current tab
  })

  addTab(newTab, {
    enterEditMode: false,
    openInBackground: !settings.get('openTabsInForeground') && !openInForeground
  })
})

webviews.bindIPC('close-window', function (tabId, args) {
  closeTab(tabId)
})

ipc.on('set-file-view', function (e, data) {
  tabs.get().forEach(function (tab) {
    if (tab.url === data.url) {
      tabs.update(tab.id, { isFileView: data.isFileView })
    }
  })
})

searchbar.events.on('url-selected', function (data) {
  var searchbarQuery = searchEngine.getSearch(urlParser.parse(data.url))
  if (searchbarQuery) {
    statistics.incrementValue('searchCounts.' + searchbarQuery.engine)
  }

  if (data.background) {
    var newTab = tabs.add({
      url: data.url,
      private: tabs.get(tabs.getSelected()).private
    })
    addTab(newTab, {
      enterEditMode: false,
      openInBackground: true
    })
  } else {
    webviews.update(tabs.getSelected(), data.url)
    tabEditor.hide()
  }
})

tabBar.events.on('tab-selected', function (id) {
  switchToTab(id)
})

tabBar.events.on('tab-closed', function (id) {
  closeTab(id)
})

module.exports = {
  addTab,
  destroyTab,
  closeTab,
  switchToTab,
  moveTabLeft,
  moveTabRight
}
