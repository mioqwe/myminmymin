const electron = require('electron')
const fs = require('fs')
const fsPromises = require("fs/promises")
const path = require('path')

const {
  app, // Module to control application life.
  protocol, // Module to control protocol handling
  BaseWindow, // Module to create native browser window.
  BrowserWindow,
  webContents,
  session,
  ipcMain: ipc,
  Menu, MenuItem,
  crashReporter,
  dialog,
  nativeTheme,
  shell,
  net,
  WebContentsView,
  clipboard,
  ClipboardItem
} = electron

crashReporter.start({
  submitURL: 'https://minbrowser.org/',
  uploadToServer: false,
  compress: true
})

if (process.argv.some(arg => arg === '-v' || arg === '--version')) {
  console.log('Min: ' + app.getVersion())
  console.log('Chromium: ' + process.versions.chrome)
  process.exit()
}

let isInstallerRunning = false
const isDevelopmentMode = process.argv.some(arg => arg === '--development-mode')
const isDebuggingEnabled = process.argv.some(arg => arg === '--debug-browser')

function clamp (n, min, max) {
  return Math.max(Math.min(n, max), min)
}

if (process.platform === 'win32') {
  (async function () {
    var squirrelCommand = process.argv[1]
    if (squirrelCommand === '--squirrel-install' || squirrelCommand === '--squirrel-updated') {
      isInstallerRunning = true
      await registryInstaller.install()
    }
    if (squirrelCommand === '--squirrel-uninstall') {
      isInstallerRunning = true
      await registryInstaller.uninstall()
    }
    if (require('electron-squirrel-startup')) {
      app.quit()
    }
  })()
}

if (isDevelopmentMode) {
  app.setPath('userData', app.getPath('userData') + '-development')
}

// workaround for flicker when focusing app (https://github.com/electron/electron/issues/17942)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows', 'true')

var userDataPath = app.getPath('userData')

settings.initialize(userDataPath)
const sessionStore = require('./js/util/sessionStore.js')({ app, settings, userDataPath, windows })

if (settings.get('userSelectedLanguage')) {
  app.commandLine.appendSwitch('lang', settings.get('userSelectedLanguage'))
}

// Set Chromium's scrollbar mode before the first renderer starts.
const scrollbarMode = settings.get('overlayScrollbars') === false ? 'classic' : 'overlay'
const enabledFeatures = app.commandLine.getSwitchValue('enable-features')
app.commandLine.appendSwitch('enable-features', [enabledFeatures, 'OverlayScrollbar:mode/' + scrollbarMode].filter(Boolean).join(','))

const browserPage = 'min://app/index.html'

var mainMenu = null
var secondaryMenu = null
var isFocusMode = false
var appIsReady = false

const isFirstInstance = app.requestSingleInstanceLock()

if (!isFirstInstance) {
  app.quit()
  return
}

var saveWindowBounds = function () {
  if (windows.getCurrent()) {
    var bounds = Object.assign(windows.getCurrent().getBounds(), {
      maximized: windows.getCurrent().isMaximized()
    })
    fs.writeFileSync(path.join(userDataPath, 'windowBounds.json'), JSON.stringify(bounds))
  }
}

function sendIPCToWindow (window, action, data) {
  if (window && window.isDestroyed()) {
    console.warn('ignoring message ' + action + ' sent to destroyed window')
    return
  }

  if (window && getWindowWebContents(window).isLoadingMainFrame()) {
    // immediately after a did-finish-load event, isLoading can still be true,
    // so wait a bit to confirm that the page is really loading
    setTimeout(function() {
      if (window.isDestroyed()) {
        return
      }
      if (getWindowWebContents(window).isLoadingMainFrame()) {
        getWindowWebContents(window).once('did-finish-load', function () {
          getWindowWebContents(window).send(action, data || {})
        })
      } else {
         getWindowWebContents(window).send(action, data || {})
      }
    }, 0)
  } else if (window) {
    getWindowWebContents(window).send(action, data || {})
  } else {
    var window = createWindow()
    getWindowWebContents(window).once('did-finish-load', function () {
      getWindowWebContents(window).send(action, data || {})
    })
  }
}

function openTabInWindow (url) {
  sendIPCToWindow(windows.getCurrent(), 'addTab', {
    url: url
  })
}

function handleCommandLineArguments (argv) {
  // the "ready" event must occur before this function can be used
  if (argv) {
    argv.forEach(function (arg, idx) {
      if (arg && arg.toLowerCase() !== __dirname.toLowerCase()) {
        // URL
        if (arg.indexOf('://') !== -1) {
          sendIPCToWindow(windows.getCurrent(), 'addTab', {
            url: arg
          })
        } else if (idx > 0 && argv[idx - 1] === '-s') {
          // search
          sendIPCToWindow(windows.getCurrent(), 'addTab', {
            url: arg
          })
        } else if (/\.(m?ht(ml)?|pdf)$/.test(arg) && fs.existsSync(arg)) {
          // local files (.html, .mht, mhtml, .pdf)
          sendIPCToWindow(windows.getCurrent(), 'addTab', {
            url: 'file://' + path.resolve(arg)
          })
        }
      }
    })
  }
}

function createWindow (customArgs = {}) {
  var bounds;

  try {
    var data = fs.readFileSync(path.join(userDataPath, 'windowBounds.json'), 'utf-8')
    bounds = JSON.parse(data)
  } catch (e) {}

  if (!bounds) { // there was an error, probably because the file doesn't exist
    var size = electron.screen.getPrimaryDisplay().workAreaSize
    bounds = {
      x: 0,
      y: 0,
      width: size.width,
      height: size.height,
      maximized: true
    }
  }

  // make the bounds fit inside a currently-active screen
  // (since the screen Min was previously open on could have been removed)
  // see: https://github.com/minbrowser/min/issues/904
  var containingRect = electron.screen.getDisplayMatching(bounds).workArea

  bounds = {
    x: clamp(bounds.x, containingRect.x, (containingRect.x + containingRect.width) - bounds.width),
    y: clamp(bounds.y, containingRect.y, (containingRect.y + containingRect.height) - bounds.height),
    width: clamp(bounds.width, 0, containingRect.width),
    height: clamp(bounds.height, 0, containingRect.height),
    maximized: bounds.maximized
  }

  return createWindowWithBounds(bounds, customArgs)
}

function createWindowWithBounds (bounds, customArgs) {
  // Respect the old title bar preference until a window controls mode is chosen.
  const isHyprland = process.platform === 'linux' && (process.env.HYPRLAND_INSTANCE_SIGNATURE ||
    (process.env.XDG_CURRENT_DESKTOP || '').toLowerCase().split(':').includes('hyprland'))
  const defaultControls = settings.get('useSeparateTitlebar') ? 'system' : (isHyprland ? 'none' : 'min')
  const windowControls = settings.get('windowControls') || defaultControls
  const useSystemFrame = windowControls === 'system'
  // Electron only supports transparency on frameless windows on Windows.
  const transparentTabBar = settings.get('transparentTabBar') === true && !(process.platform === 'win32' && useSystemFrame)

  const newWin = new BaseWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: (process.platform === 'win32' ? 400 : 320), // controls take up more horizontal space on Windows
    minHeight: 350,
    titleBarStyle: useSystemFrame ? 'default' : 'hidden',
    trafficLightPosition: { x: 12, y: 10 },
    icon: __dirname + '/icons/icon256.png',
    frame: useSystemFrame,
    alwaysOnTop: settings.get('windowAlwaysOnTop'),
    transparent: transparentTabBar,
    backgroundColor: transparentTabBar ? '#00000000' : '#fff',
  })

  // windows and linux always use a menu button in the upper-left corner instead
  // if frame: false is set, this won't have any effect, but it does apply on Linux if "use separate titlebar" is enabled
  if (process.platform !== 'darwin') {
    newWin.setMenuBarVisibility(false)
  }

  const mainView = new WebContentsView({
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      nodeIntegrationInWorker: true, // used by ProcessSpawner
      additionalArguments: [
        '--user-data-path=' + userDataPath,
        '--window-controls=' + windowControls,
        ...(transparentTabBar ? ['--transparent-tab-bar'] : []),
        '--app-version=' + app.getVersion(),
        '--app-name=' + app.getName(),
        ...((isDevelopmentMode ? ['--development-mode'] : [])),
        '--window-id=' + windows.nextId
      ]
    }
  })

  if (bounds.maximized) {
    newWin.maximize()

    mainView.webContents.once('did-finish-load', function () {
      sendIPCToWindow(newWin, 'maximize')
    })
  }

  const chromeFrame = new electron.View()
  if (transparentTabBar) {
    // Only the browser chrome should be transparent, never the page views.
    newWin.contentView.setBackgroundColor('#00000000')
    chromeFrame.setBackgroundColor('#00000000')
    mainView.setBackgroundColor('#00000000')
  }
  chromeFrame.addChildView(mainView)
  newWin.contentView.addChildView(chromeFrame)

  // Sometimes the actual content bounds are only available once Chromium loads.
  mainView.webContents.once('did-finish-load', () => layoutBrowserChrome(newWin))
  mainView.webContents.on('did-start-loading', function () {
    const state = windows.getState(newWin)
    if (state.tabSearchBottom) {
      state.tabSearchBottom = 0
      layoutBrowserChrome(newWin)
    }
  })

  mainView.webContents.ipc.on('set-window-title', function(e, title) {
    newWin.title = title
  })

  mainView.webContents.ipc.on('initial-window-tabs', function (e) {
    e.returnValue = e.senderFrame?.url === browserPage && !e.senderFrame.parent ? windows.getState(newWin).tabSession : null
  })

  mainView.webContents.ipc.on('window-tab-state', function (e, tabSession) {
    if (e.senderFrame?.url === browserPage && !e.senderFrame.parent) {
      sessionStore.update(newWin, tabSession)
    }
  })

  mainView.webContents.ipc.handle('move-tab-to-new-window', function (e, tab) {
    if (e.senderFrame?.url !== browserPage || e.senderFrame.parent || isFocusMode || typeof tab?.id !== 'string') {
      return false
    }
    if (!windows.getState(newWin).tabSession.tabs.some(entry => entry.id === tab.id) && viewStateMap[tab.id]?.ownerWindow !== newWin) {
      return false
    }

    createWindow({
      initialSession: { tabs: [{ ...tab, selected: true }] },
      transferViewId: viewStateMap[tab.id]?.ownerWindow === newWin ? tab.id : undefined
    })
    return true
  })

  mainView.webContents.ipc.on('tab-search-overlay-bounds', function (e, bottom) {
    if (e.senderFrame?.url === browserPage && !e.senderFrame.parent && Number.isFinite(bottom)) {
      windows.getState(newWin).tabSearchBottom = Math.max(0, Math.ceil(bottom))
      layoutBrowserChrome(newWin)
    }
  })

  function getTabSearchTarget (e, windowId, tabId) {
    if (e.senderFrame?.url !== browserPage || e.senderFrame.parent || isFocusMode || typeof tabId !== 'string') {
      return null
    }
    return windows.openWindows.find(w => w.id === windowId && w.win !== newWin && !w.closed && w.state.searchTabs?.some(tab => tab.id === tabId))
  }

  mainView.webContents.ipc.on('close-tab-in-window', function (e, windowId, tabId) {
    const target = getTabSearchTarget(e, windowId, tabId)
    if (target) {
      sendIPCToWindow(target.win, 'close-tab-from-search', tabId)
    }
  })

  mainView.webContents.ipc.on('switch-to-tab-in-window', function (e, windowId, tabId) {
    const target = getTabSearchTarget(e, windowId, tabId)
    if (!target) {
      return
    }
    if (target.win.isMinimized()) {
      target.win.restore()
    }
    target.win.focus()
    sendIPCToWindow(target.win, 'select-tab-from-search', tabId)
  })

  newWin.on('resize', function () {
    // The result of getContentBounds doesn't update until the next tick
    setTimeout(() => layoutBrowserChrome(newWin), 0)
  })

  newWin.on('close', function () {
    // save the window size for the next launch of the app
    saveWindowBounds()
  })

  newWin.on('focus', function () {
    if (!windows.getState(newWin).isMinimized) {
      sendIPCToWindow(newWin, 'windowFocus')
    }
  })

  newWin.on('minimize', function () {
    sendIPCToWindow(newWin, 'minimize')
    windows.getState(newWin).isMinimized = true
  })

  newWin.on('restore', function () {
    windows.getState(newWin).isMinimized = false
  })

  newWin.on('maximize', function () {
    sendIPCToWindow(newWin, 'maximize')
  })

  newWin.on('unmaximize', function () {
    sendIPCToWindow(newWin, 'unmaximize')
  })
  
  newWin.on('focus', function () {
    sendIPCToWindow(newWin, 'focus')
  })

  newWin.on('blur', function () {
    // if the devtools for this window are focused, this check will be false, and we keep the focused class on the window
    if (BaseWindow.getFocusedWindow() !== newWin) {
      sendIPCToWindow(newWin, 'blur')
    }
  })

  newWin.on('enter-full-screen', function () {
    sendIPCToWindow(newWin, 'enter-full-screen')
  })

  newWin.on('leave-full-screen', function () {
    sendIPCToWindow(newWin, 'leave-full-screen')
    // https://github.com/minbrowser/min/issues/1093
    newWin.setMenuBarVisibility(false)
  })

  newWin.on('enter-html-full-screen', function () {
    sendIPCToWindow(newWin, 'enter-html-full-screen')
  })

  newWin.on('leave-html-full-screen', function () {
    sendIPCToWindow(newWin, 'leave-html-full-screen')
    // https://github.com/minbrowser/min/issues/952
    newWin.setMenuBarVisibility(false)
  })

  /*
  Handles events from mouse buttons
  Unsupported on macOS, and on Linux, there is a default handler already,
  so registering a handler causes events to happen twice.
  See: https://github.com/electron/electron/issues/18322
  */
  if (process.platform === 'win32') {
    newWin.on('app-command', function (e, command) {
      if (command === 'browser-backward') {
        sendIPCToWindow(newWin, 'goBack')
      } else if (command === 'browser-forward') {
        sendIPCToWindow(newWin, 'goForward')
      }
    })
  }

  // prevent remote pages from being loaded using drag-and-drop, since they would have node access
  mainView.webContents.on('will-navigate', function (e, url) {
    if (url !== browserPage) {
      e.preventDefault()
    }
  })

  mainView.webContents.on('before-input-event', function(e, input) {
    sendIPCToWindow(newWin, 'before-input-event', input)
  })

  newWin.setTouchBar(buildTouchBar())

  windows.addWindow(newWin, mainView, chromeFrame, customArgs.initialSession)
  layoutBrowserChrome(newWin)
  if (customArgs.transferViewId) {
    transferViewToWindow(customArgs.transferViewId, newWin)
    windows.getState(newWin).tabSession.transferViewId = customArgs.transferViewId
  }
  mainView.webContents.loadURL(browserPage)

  return newWin
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
app.on('ready', function () {
  settings.set('restartNow', false)
  appIsReady = true

  /* the installer launches the app to install registry items and shortcuts,
  but if that's happening, we shouldn't display anything */
  if (isInstallerRunning) {
    return
  }

  registerBundleProtocol(session.defaultSession)

  const sessions = sessionStore.restore()
  // Create the most recently used window last so it opens in front.
  const restoredWindows = sessions.reverse().map(initialSession => createWindow({ initialSession }))
  const newWin = restoredWindows.pop() || createWindow()

  getWindowWebContents(newWin).once('did-finish-load', function () {
    // if a URL was passed as a command line argument (probably because Min is set as the default browser on Linux), open it.
    handleCommandLineArguments(process.argv)

    // there is a URL from an "open-url" event (on Mac)
    if (global.URLToOpen) {
      // if there is a previously set URL to open (probably from opening a link on macOS), open it
      sendIPCToWindow(newWin, 'addTab', {
        url: global.URLToOpen
      })
      global.URLToOpen = null
    }
  })

  mainMenu = buildAppMenu()
  Menu.setApplicationMenu(mainMenu)
  createDockMenu()
})

app.on('open-url', function (e, url) {
  if (appIsReady) {
    sendIPCToWindow(windows.getCurrent(), 'addTab', {
      url: url
    })
  } else {
    global.URLToOpen = url // this will be handled later in the createWindow callback
  }
})

// handoff support for macOS
app.on('continue-activity', function(e, type, userInfo, details) {
  if (type === 'NSUserActivityTypeBrowsingWeb' && details.webpageURL) {
    e.preventDefault()
    sendIPCToWindow(windows.getCurrent(), 'addTab', {
      url: details.webpageURL
    })
  }
})

app.on('second-instance', function (e, argv, workingDir) {
  if (windows.getCurrent()) {
    if (windows.getCurrent().isMinimized()) {
      windows.getCurrent().restore()
    }
    windows.getCurrent().focus()
    // add a tab with the new URL
    handleCommandLineArguments(argv)
  }
})

/**
 * Emitted when the application is activated, which usually happens when clicks on the applications's dock icon
 * https://github.com/electron/electron/blob/master/docs/api/app.md#event-activate-os-x
 *
 * Opens a new tab when all tabs are closed, and min is still open by clicking on the application dock icon
 */
app.on('activate', function (/* e, hasVisibleWindows */) {
  if (!windows.getCurrent() && appIsReady) { // sometimes, the event will be triggered before the app is ready, and creating new windows will fail
    createWindow()
  }
})

ipc.on('focusMainWebContents', function (e) {
  windows.windowFromContents(e.sender)?.browserContents.focus()
})

ipc.on('showSecondaryMenu', function (event, data) {
  if (!secondaryMenu) {
    secondaryMenu = buildAppMenu({ secondary: true })
  }
  secondaryMenu.popup({
    x: data.x,
    y: data.y
  })
})

ipc.on('handoffUpdate', function(e, data) {
  if (app.setUserActivity && data.url && data.url.startsWith('http')) {
    app.setUserActivity('NSUserActivityTypeBrowsingWeb', {}, data.url)
  } else if (app.invalidateCurrentActivity) {
    app.invalidateCurrentActivity()
  }
})

ipc.on('quit', function () {
  app.quit()
})

/* places service */

const placesPage = 'file://' + __dirname + '/js/places/placesService.html'

let placesWindow = null
let placesWindowReady = false

app.once('ready', function() {
  placesWindow = new BrowserWindow({
    width: 300,
    height: 300,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })

  placesWindow.loadURL(placesPage)

  placesWindow.webContents.once('did-finish-load', () => {
    placesWindowReady = true
  })
})

ipc.on('places-connect', function (e) {
  if (placesWindowReady) {
    placesWindow.webContents.postMessage('places-connect', null, e.ports)
  } else {
    placesWindow.webContents.once('did-finish-load', () => {
      placesWindow.webContents.postMessage('places-connect', null, e.ports)
    })
  }
})

function getWindowWebContents (win) {
  return windows.getState(win).chromeView.webContents
}

function layoutBrowserChrome (win) {
  if (win.isDestroyed()) return

  const { chromeView, chromeFrame, tabSearchBottom } = windows.getState(win)
  const { width, height } = win.getContentBounds()
  const bounds = { x: 0, y: 0, width, height }
  const children = win.contentView.children
  const overlay = tabSearchBottom > 0 && children.length > 1

  // Clip and raise the chrome, not the page. The chrome renderer still sees the
  // full window, so layout and keyboard navigation don't depend on the clip.
  chromeFrame.setBounds({ ...bounds, height: overlay ? Math.min(height, tabSearchBottom) : height })
  chromeView.setBounds(bounds)
  const index = overlay ? children.length - 1 : 0
  if (children[index] !== chromeFrame) {
    win.contentView.addChildView(chromeFrame, index)
  }
}

/* translate service */

const translatePage = 'min://app/pages/translateService/index.html'
const translatePreload = __dirname + '/pages/translateService/translateServicePreload.js'

app.on('ready', function() {
  ipc.on('page-translation-session-create', function(e) {
    let translateWindow = new BrowserWindow({
      width: 300,
      height: 300,
      show: false,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: translatePreload
      }
    })
  
    translateWindow.loadURL(translatePage)
    // translateWindow.webContents.openDevTools({mode: 'detach'})

    translateWindow.webContents.once('did-finish-load', function() {
      translateWindow.webContents.postMessage('page-translation-session-create', null, e.ports)
    })
  })
})
