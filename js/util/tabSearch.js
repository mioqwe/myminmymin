function getSearchTerms (query) {
  return query.toLowerCase().trim().split(/\s+/).filter(Boolean)
}

function matchesTab (terms, tab) {
  const searchableText = [tab.title, tab.url].filter(Boolean).join(' ').toLowerCase()
  return terms.every(term => searchableText.includes(term))
}

module.exports = { getSearchTerms, matchesTab }
