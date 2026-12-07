const EventEmitter = require('events')
const { ipcRenderer } = require('electron')

let overlayBottom = 0

var webviews = require('webviews.js')
var keybindings = require('keybindings.js')
var urlParser = require('util/urlParser.js')
var searchbarPlugins = require('searchbar/searchbarPlugins.js')
var keyboardNavigationHelper = require('util/keyboardNavigationHelper.js')

function openURLInBackground (url) { // used to open a url in the background, without leaving the searchbar
  searchbar.events.emit('url-selected', { url: url, background: true })

  var i = searchbar.el.querySelector('.searchbar-item:focus')
  if (i) { // remove the highlight from an awesomebar result item, if there is one
    i.blur()
  }
}

var searchbar = {
  el: document.getElementById('searchbar'),
  associatedInput: null,
  scope: null,
  events: new EventEmitter(),
  show: function (associatedInput, scope = null) {
    searchbar.el.hidden = false
    searchbar.associatedInput = associatedInput
    searchbar.scope = scope
    if (scope) {
      associatedInput.dataset.searchbarScope = scope
      searchbar.el.dataset.searchbarScope = scope
    } else {
      delete associatedInput.dataset.searchbarScope
      delete searchbar.el.dataset.searchbarScope
    }
    searchbarPlugins.setScope(scope)
    searchbar.updateOverlayBounds()
  },
  hide: function () {
    if (searchbar.scope) {
      delete searchbar.associatedInput.dataset.searchbarScope
      delete searchbar.el.dataset.searchbarScope
      searchbar.scope = null
      searchbarPlugins.setScope(null)
    } else {
      searchbarPlugins.clearAll()
    }
    searchbar.associatedInput = null
    searchbar.el.hidden = true
    searchbar.updateOverlayBounds()
  },
  getValue: function () {
    var text = searchbar.associatedInput.value
    return text.replace(text.substring(searchbar.associatedInput.selectionStart, searchbar.associatedInput.selectionEnd), '')
  },
  showResults: function (text, inputFlags = {}) {
    searchbarPlugins.run(text, searchbar.associatedInput, inputFlags)
    searchbar.updateOverlayBounds()
  },
  updateOverlayBounds: function () {
    const bottom = searchbar.scope === 'tabs' ? Math.ceil(searchbar.el.getBoundingClientRect().bottom) : 0
    if (bottom !== overlayBottom) {
      overlayBottom = bottom
      ipcRenderer.send('tab-search-overlay-bounds', bottom)
    }
  },
  activateFirstResult: function () {
    const firstItem = searchbarPlugins.getContainer(searchbar.scope)?.querySelector('.searchbar-item')
    if (firstItem) {
      firstItem.click()
    }
  },
  openURL: function (url, event) {
    if (searchbar.scope) {
      return false
    }

    var hasURLHandler = searchbarPlugins.runURLHandlers(url)
    if (hasURLHandler) {
      return
    }

    if (event && (window.platformType === 'mac' ? event.metaKey : event.ctrlKey)) {
      openURLInBackground(url)
      return true
    } else {
      searchbar.events.emit('url-selected', { url: url, background: false })
      // focus the webview, so that autofocus inputs on the page work
      webviews.focus()
      return false
    }
  }
}

keyboardNavigationHelper.addToGroup('searchbar', searchbar.el)
new window.ResizeObserver(searchbar.updateOverlayBounds).observe(searchbar.el)

// mod+enter navigates to searchbar URL + ".com"
keybindings.defineShortcut('completeSearchbar', function () {
  if (searchbar.associatedInput && !searchbar.scope) {
    var value = searchbar.associatedInput.value

    // if the text is already a URL, navigate to that page
    if (urlParser.isPossibleURL(value)) {
      searchbar.events.emit('url-selected', { url: value, background: false })
    } else {
      searchbar.events.emit('url-selected', { url: urlParser.parse(value + '.com'), background: false })
    }
  }
})

searchbarPlugins.initialize(searchbar.openURL)

module.exports = searchbar
