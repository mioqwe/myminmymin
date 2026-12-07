/* global app, destroyViewsForWindow, sessionStore */

const windows = {
  openWindows: [],
  nextId: 1,
  windowFromContents: function (webContents) {
    return windows.openWindows.find(w => !w.closed && w.browserContents === webContents)
  },
  addWindow: function (window, chromeView, chromeFrame, initialSession = {}) {
    const browserContents = chromeView.webContents
    const entry = {
      id: windows.nextId.toString(),
      win: window,
      browserContents,
      state: {
        chromeView,
        chromeFrame,
        tabSearchBottom: 0,
        lastFocused: Date.now(),
        tabSession: { tabs: [], closedTabs: [], ...initialSession }
      }
    }
    windows.openWindows.push(entry)

    window.on('focus', function () {
      windows.getState(window).lastFocused = Date.now()
    })

    window.on('close', function () {
      sessionStore.windowClosing()
      window.contentView.children.forEach(child => {
        if (child !== chromeFrame) window.contentView.removeChildView(child)
      })
      entry.closed = true
    })

    window.on('closed', function () {
      windows.openWindows.splice(windows.openWindows.indexOf(entry), 1)
      destroyViewsForWindow(window)
      if (!browserContents.isDestroyed()) {
        browserContents.destroy()
      }
      sessionStore.windowClosed()

      // Quit on last window closed (ignoring secondary and hidden windows).
      if (windows.openWindows.length === 0 && process.platform !== 'darwin') {
        app.quit()
      }
    })

    windows.nextId++
  },
  getCurrent: function () {
    const lastFocused = windows.openWindows.filter(w => !w.closed).sort((a, b) => b.state.lastFocused - a.state.lastFocused)[0]
    if (lastFocused) {
      return lastFocused.win
    } else {
      return null
    }
  },
  getAll: function () {
    return windows.openWindows.filter(w => !w.closed).map(w => w.win)
  },
  getState: function (window) {
    return windows.openWindows.find(w => w.win === window).state
  }
}
