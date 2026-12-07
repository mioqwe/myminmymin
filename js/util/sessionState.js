const SESSION_VERSION = 3

function keepPublicTabs (tabs) {
  return tabs.filter(tab => tab && typeof tab.url === 'string' && !tab.private)
}

function serializeSession (sessions) {
  return {
    version: SESSION_VERSION,
    windows: sessions.map(session => ({
      tabs: keepPublicTabs(session.tabs),
      closedTabs: keepPublicTabs(session.closedTabs).slice(-10)
    }))
  }
}

function deserializeSession (data) {
  if (data.version === SESSION_VERSION && Array.isArray(data.windows)) {
    return serializeSession(data.windows).windows
  }

  // Older Min versions kept tabs under named groups. Flatten them in their saved
  // order, with the most recently active group's selected tab still selected.
  if ((data.version === 2 || data.version === undefined) && Array.isArray(data.state?.tasks)) {
    const groups = data.state.tasks.map(group => ({
      tabs: keepPublicTabs(group.tabs),
      closedTabs: keepPublicTabs(group.tabHistory?.stack || [])
    }))
    const lastActive = group => group.tabs.reduce((latest, tab) => Math.max(latest, tab.lastActivity || 0), 0)
    const recent = groups.filter(group => group.tabs.length).sort((a, b) => lastActive(b) - lastActive(a))[0]
    const selected = recent?.tabs.find(tab => tab.selected) || recent?.tabs.slice().sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))[0]
    return [{
      tabs: groups.flatMap(group => group.tabs.map(tab => ({ ...tab, selected: tab === selected }))),
      closedTabs: groups.flatMap(group => group.closedTabs).sort((a, b) => (a.lastActivity || 0) - (b.lastActivity || 0)).slice(-10)
    }]
  }

  throw new Error('Unsupported browser session format')
}

module.exports = { SESSION_VERSION, deserializeSession, serializeSession }
