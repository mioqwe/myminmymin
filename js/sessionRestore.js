const { ipcRenderer } = require('electron')
const browserUI = require('browserUI.js')
const tabBar = require('navbar/tabBar.js')
const tabEditor = require('navbar/tabEditor.js')
const TabStack = require('tabRestore.js')
const windowSync = require('tabState/windowSync.js')

function restore () {
  const session = ipcRenderer.sendSync('initial-window-tabs') || {}
  for (const tab of session.tabs || []) {
    const id = tabs.add(tab, { atEnd: true })
    if (id === session.transferViewId) {
      tabs.update(id, { hasWebContents: true })
    }
  }
  tabs.tabHistory = new TabStack({ stack: session.closedTabs || [] })

  if (!tabs.count()) {
    browserUI.addTab()
  } else {
    tabBar.updateAll()
    const selected = tabs.getSelected() || tabs.getAtIndex(0).id
    browserUI.switchToTab(selected)

    if (session.focusNewTab) {
      if (tabs.get(selected).url) {
        browserUI.addTab()
      } else {
        tabEditor.show(selected)
      }
    }
  }
  // Publish immediately after initialization so other windows can list these tabs.
  windowSync.publish()
}

module.exports = { restore }
