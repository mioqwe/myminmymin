const { ipcRenderer } = require('electron')

let otherWindows = []
let fingerprint = '[]'
const listeners = []

function initialize () {
  ipcRenderer.on('other-window-tabs', function (e, windows) {
    const nextFingerprint = JSON.stringify(windows)
    if (fingerprint === nextFingerprint) return
    fingerprint = nextFingerprint
    otherWindows = windows
    listeners.forEach(listener => listener())
  })

  let pending = false
  tabs.on('change', function () {
    if (!pending) {
      pending = true
      queueMicrotask(function () {
        pending = false
        publish()
      })
    }
  })
}

function publish () {
  ipcRenderer.send('window-tab-state', tabs.getSession())
}

function getOtherWindows () {
  return otherWindows
}

function onOtherWindowsChanged (listener) {
  listeners.push(listener)
}

module.exports = { initialize, publish, getOtherWindows, onOtherWindowsChanged }
