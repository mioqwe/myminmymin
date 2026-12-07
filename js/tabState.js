const TabList = require('tabState/tab.js')

function initialize () {
  window.tabs = new TabList()
}

module.exports = { initialize }
