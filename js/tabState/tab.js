const EventEmitter = require('events')
const TabStack = require('../tabRestore.js')

const temporaryProperties = new Set(['hasAudio', 'previewImage', 'loaded', 'hasWebContents'])

class TabList extends EventEmitter {
  constructor () {
    super()
    this.tabs = []
    this.tabHistory = new TabStack()
  }

  notify (event, ...args) {
    // Let the caller finish updating the tab strip before notifying observers.
    queueMicrotask(() => {
      this.emit(event, ...args)
      this.emit('change')
    })
  }

  add (tab = {}, { atEnd = false } = {}) {
    const id = String(tab.id || Math.round(Math.random() * 100000000000000000))
    const entry = {
      url: '',
      title: '',
      lastActivity: Date.now(),
      private: false,
      readerable: false,
      scrollPosition: 0,
      selected: false,
      muted: false,
      isFileView: false,
      ...this.toPermanentState(tab),
      id,
      loaded: false,
      hasAudio: false,
      previewImage: '',
      hasWebContents: false
    }

    if (atEnd) {
      this.tabs.push(entry)
    } else {
      this.tabs.splice(this.getSelectedIndex() + 1, 0, entry)
    }

    this.notify('tab-added', id)
    return id
  }

  update (id, data) {
    const tab = this.tabs[this.getIndex(id)]
    if (!tab) {
      return
    }

    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) {
        throw new ReferenceError('Key ' + key + ' is undefined.')
      }
      if (tab[key] === value) {
        continue
      }
      tab[key] = value
      this.notify('tab-updated', id, key, value)
      if (key === 'url' && tab.scrollPosition !== 0) {
        tab.scrollPosition = 0
        this.notify('tab-updated', id, 'scrollPosition', 0)
      }
    }
  }

  destroy (id, { remember = true } = {}) {
    const index = this.getIndex(id)
    if (index < 0) {
      return false
    }

    const [closedTab] = this.tabs.splice(index, 1)
    if (remember) {
      this.tabHistory.push(this.toPermanentState(closedTab))
    }
    this.notify('tab-destroyed', id)
    return index
  }

  get (id) {
    if (!id) {
      return this.tabs.map(tab => ({ ...tab }))
    }
    const tab = this.tabs[this.getIndex(id)]
    return tab && { ...tab }
  }

  has (id) {
    return this.getIndex(id) !== -1
  }

  getIndex (id) {
    return this.tabs.findIndex(tab => tab.id === id)
  }

  getSelected () {
    return this.tabs[this.getSelectedIndex()]?.id || null
  }

  getSelectedIndex () {
    return this.tabs.findIndex(tab => tab.selected)
  }

  getAtIndex (index) {
    return this.tabs[index]
  }

  setSelected (id) {
    if (!this.has(id)) {
      throw new ReferenceError('Attempted to select a tab that does not exist.')
    }
    this.tabs.forEach(tab => {
      tab.selected = tab.id === id
      if (tab.selected) {
        tab.lastActivity = Date.now()
      }
    })
    this.notify('tab-selected', id)
  }

  moveBy (id, offset) {
    const index = this.getIndex(id)
    const next = index + offset
    if (index !== -1 && this.tabs[next]) {
      const [tab] = this.tabs.splice(index, 1)
      this.tabs.splice(next, 0, tab)
      this.notify('tab-splice')
    }
  }

  count () {
    return this.tabs.length
  }

  isEmpty () {
    return this.tabs.length === 0 || (this.tabs.length === 1 && !this.tabs[0].url)
  }

  forEach (fn) {
    this.tabs.forEach(fn)
  }

  splice (...args) {
    const removed = this.tabs.splice(...args)
    this.notify('tab-splice')
    return removed
  }

  toPermanentState (tab) {
    return Object.fromEntries(Object.entries(tab).filter(([key]) => !temporaryProperties.has(key)))
  }

  getSession () {
    return {
      tabs: this.tabs.map(tab => this.toPermanentState(tab)),
      closedTabs: this.tabHistory.stack.slice()
    }
  }
}

module.exports = TabList
