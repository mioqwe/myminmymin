const fs = require('fs')
const path = require('path')
const writeFileAtomic = require('write-file-atomic')
const { SESSION_VERSION, deserializeSession, serializeSession } = require('./sessionState.js')

function createSessionStore ({ app, settings, userDataPath, windows }) {
  let sessionSaveTimer
  let lastSavedSession
  let isQuittingBrowser = false
  let keepOldSession = false

  function getInitialSessions () {
    const sessionFile = path.join(userDataPath, 'sessionRestore.json')
    let saved
    try {
      saved = fs.readFileSync(sessionFile, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [{ tabs: [{ url: 'https://minbrowser.github.io/min/tour', selected: true }] }]
      }
      console.error('Could not read the previous browser session', error)
      keepOldSession = true
      return []
    }

    try {
      const data = JSON.parse(saved)
      const restored = deserializeSession(data)

      const startupOption = settings.get('startupTabOption') || 2
      if (data.version !== SESSION_VERSION) {
        try {
          fs.copyFileSync(sessionFile, path.join(userDataPath, 'sessionRestore-before-tasks-removal.json'), fs.constants.COPYFILE_EXCL)
        } catch (error) {
          if (error.code !== 'EEXIST') throw error
        }
      } else if (startupOption === 3) {
        return []
      }

      if (restored.length && startupOption === 2) {
        restored[0].focusNewTab = true
      }
      return restored
    } catch (error) {
      console.error('Could not restore the previous browser session', error)
      const backupPath = path.join(userDataPath, 'sessionRestoreBackup-' + Date.now() + '.json')
      try {
        writeFileAtomic.sync(backupPath, saved)
        return [{ tabs: [{ url: 'min://app/pages/sessionRestoreError/index.html?backupLoc=' + encodeURIComponent(backupPath), selected: true }] }]
      } catch (backupError) {
        console.error('Could not back up the previous browser session', backupError)
        keepOldSession = true
        return []
      }
    }
  }

  function saveBrowserSession () {
    const entries = windows.openWindows.filter(entry => !entry.closed)
    if (keepOldSession || entries.length === 0) {
      return
    }

    // Keep the most recently used window first so it is restored in front.
    entries.sort((a, b) => (b.state.lastFocused || 0) - (a.state.lastFocused || 0))
    const serialized = JSON.stringify(serializeSession(entries.map(entry => entry.state.tabSession)))
    if (serialized !== lastSavedSession) {
      try {
        writeFileAtomic.sync(path.join(userDataPath, 'sessionRestore.json'), serialized)
        lastSavedSession = serialized
      } catch (error) {
        console.error('Could not save the browser session', error)
      }
    }
  }

  function scheduleBrowserSessionSave () {
    if (!sessionSaveTimer && !isQuittingBrowser) {
      sessionSaveTimer = setTimeout(function () {
        sessionSaveTimer = null
        saveBrowserSession()
      }, 500)
    }
  }

  function updateWindowTabSession (win, tabSession) {
    const state = windows.getState(win)
    state.tabSession = tabSession
    scheduleBrowserSessionSave()

    const searchTabs = tabSession.tabs.map(({ id, title, url, private: isPrivate, lastActivity }) => ({ id, title, url, private: isPrivate, lastActivity }))
    const fingerprint = JSON.stringify(searchTabs)
    if (fingerprint !== state.searchTabsFingerprint) {
      state.searchTabs = searchTabs
      state.searchTabsFingerprint = fingerprint
      publishOtherWindowTabs()
    }
  }

  function publishOtherWindowTabs () {
    const entries = windows.openWindows.filter(entry => !entry.closed)
    const snapshots = entries.map(({ id, state }) => ({
      id,
      tabs: state.searchTabs || []
    }))
    entries.forEach(({ id, state, browserContents }) => {
      // The renderer registers its listener before its first publication.
      if (state.searchTabs && !browserContents.isDestroyed()) {
        browserContents.send('other-window-tabs', snapshots.filter(snapshot => snapshot.id !== id))
      }
    })
  }

  app.on('before-quit', function () {
    isQuittingBrowser = true
    clearTimeout(sessionSaveTimer)
    saveBrowserSession()
  })

  return {
    restore: getInitialSessions,
    update: updateWindowTabSession,
    windowClosing () {
      if (!isQuittingBrowser && windows.getAll().length === 1) {
        saveBrowserSession()
      }
    },
    windowClosed () {
      if (!isQuittingBrowser) {
        publishOtherWindowTabs()
        scheduleBrowserSessionSave()
      }
    }
  }
}

module.exports = createSessionStore
