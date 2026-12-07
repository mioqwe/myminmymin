const { ipcRenderer } = require('electron')
var searchbar = require('searchbar/searchbar.js')
var webviews = require('webviews.js')
var modalMode = require('modalMode.js')
var urlParser = require('util/urlParser.js')
var keyboardNavigationHelper = require('util/keyboardNavigationHelper.js')
var bookmarkStar = require('navbar/bookmarkStar.js')
var contentBlockingToggle = require('navbar/contentBlockingToggle.js')

const tabEditor = {
  container: document.getElementById('tab-editor'),
  input: document.getElementById('tab-editor-input'),
  star: null,
  isShown: false,
  isTabSearchOpen: function () {
    return searchbar.scope === 'tabs'
  },
  showTabSearch: function () {
    const tabId = tabs?.getSelected()
    if (tabId) {
      tabEditor.show(tabId, '', true, 'tabs')
    }
  },
  show: function (tabId, editingValue, showSearchbar, scope = null) {
    /* Edit mode is not available in modal mode. */
    if (modalMode.enabled()) {
      return
    }

    tabEditor.container.hidden = false
    tabEditor.isShown = true

    if (scope) {
      tabEditor.star.hidden = true
      tabEditor.contentBlockingToggle.hidden = true
    } else {
      bookmarkStar.update(tabId, tabEditor.star)
      contentBlockingToggle.update(tabId, tabEditor.contentBlockingToggle)
    }

    if (scope === 'tabs') {
      if (webviews.placeholderRequests.includes('editMode')) {
        webviews.hidePlaceholder('editMode', { focus: false })
      }
    } else {
      webviews.requestPlaceholder('editMode')
    }
    webviews.releaseFocus()

    document.body.classList.add('is-edit-mode')

    var currentURL = urlParser.getSourceURL(tabs.get(tabId).url)
    if (currentURL === 'min://newtab') {
      currentURL = ''
    }

    const placeholder = l(scope === 'tabs' ? 'tabSearchLabel' : 'searchbarPlaceholder')
    tabEditor.input.setAttribute('placeholder', placeholder)
    tabEditor.input.setAttribute('aria-label', placeholder)
    tabEditor.input.removeAttribute('data-autocomplete-text')
    tabEditor.input.removeAttribute('data-autocomplete-ref')
    tabEditor.input.value = scope ? '' : editingValue || currentURL
    tabEditor.input.focus()
    if (!editingValue && !scope) {
      tabEditor.input.select()
    }
    // https://github.com/minbrowser/min/discussions/1506
    tabEditor.input.scrollLeft = 0

    searchbar.show(tabEditor.input, scope)

    if (showSearchbar !== false) {
      searchbar.showResults(scope ? '' : editingValue || '')
    }

    /* animation */
    if (tabs.count() > 1) {
      requestAnimationFrame(function () {
        var item = document.querySelector(`.tab-item[data-tab="${tabId}"]`)
        if (!item || !tabEditor.isShown) return
        var originCoordinates = item.getBoundingClientRect()

        var finalCoordinates = document.querySelector('#tabs').getBoundingClientRect()

        var translateX = Math.min(Math.round(originCoordinates.x - finalCoordinates.x) * 0.45, window.innerWidth)

        tabEditor.container.style.opacity = 0
        tabEditor.container.style.transform = `translateX(${translateX}px)`
        requestAnimationFrame(function () {
          tabEditor.container.style.transition = '0.135s all'
          tabEditor.container.style.opacity = 1
          tabEditor.container.style.transform = ''
        })
      })
    }
  },
  hide: function () {
    tabEditor.container.hidden = true
    tabEditor.container.removeAttribute('style')
    tabEditor.isShown = false

    tabEditor.input.blur()
    searchbar.hide()

    document.body.classList.remove('is-edit-mode')

    if (webviews.placeholderRequests.includes('editMode')) {
      webviews.hidePlaceholder('editMode')
    }
  },
  initialize: function () {
    tabEditor.star = bookmarkStar.create()
    tabEditor.container.appendChild(tabEditor.star)

    tabEditor.contentBlockingToggle = contentBlockingToggle.create()
    tabEditor.container.appendChild(tabEditor.contentBlockingToggle)

    keyboardNavigationHelper.addToGroup('searchbar', tabEditor.container)

    tabEditor.input.addEventListener('input', function (e) {
      if (e.isComposing) {
        // This input will instead be handled during the compositionend event
        return
      }

      // handles all inputs except for the case where the selection is moved (since we call preventDefault() there)
      searchbar.showResults(this.value, {
        isDeletion: e.inputType?.includes('delete')
      })
    })

    tabEditor.input.addEventListener('compositionend', function (e) {
      searchbar.showResults(this.value)
    })

    tabEditor.input.addEventListener('keydown', function (e) {
      if (searchbar.scope && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault()
        searchbar.activateFirstResult()
      }
    })

    tabEditor.input.addEventListener('keypress', function (e) {
      if (searchbar.scope) {
        return
      }

      if (e.keyCode === 13) { // return key pressed; update the url
        if (this.getAttribute('data-autocomplete-text') && this.getAttribute('data-autocomplete-text').toLowerCase() === this.value.toLowerCase()) {
          // The original autocompletion can contain additional information, such as a protocol or different capitalization than what was typed
          searchbar.openURL(this.getAttribute('data-autocomplete-ref') || this.getAttribute('data-autocomplete-text'), e)
        } else {
          searchbar.openURL(this.value, e)
        }
        e.preventDefault()
      }

      // on keydown, if the autocomplete result doesn't change, we move the selection instead of regenerating it to avoid race conditions with typing. Adapted from https://github.com/patrickburke/jquery.inlineComplete

      if (e.key && this.selectionEnd === this.value.length && this.value[this.selectionStart] === e.key) {
        this.selectionStart += 1
        e.preventDefault()
        searchbar.showResults(this.value.substring(0, this.selectionStart), {})
      }
    })

    document.getElementById('webviews').addEventListener('click', function () {
      tabEditor.hide()
    })
    ipcRenderer.on('page-clicked', function (e, tabId) {
      if (tabEditor.isTabSearchOpen() && tabId === tabs.getSelected()) {
        tabEditor.hide()
      }
    })
  }
}

tabEditor.initialize()

module.exports = tabEditor
