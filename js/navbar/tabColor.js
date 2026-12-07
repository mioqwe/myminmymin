var webviews = require('webviews.js')
var settings = require('util/settings/settings.js')

const colorExtractorCanvas = document.createElement('canvas')
const colorExtractorContext = colorExtractorCanvas.getContext('2d')

const textColorNN = require('ext/textColor/textColor.js')

const defaultColors = {
  private: ['rgb(58, 44, 99)', 'white'],
  lightMode: ['rgb(255, 255, 255)', 'black'],
  darkMode: ['rgb(33, 37, 43)', 'white']
}

function getHours () {
  const date = new Date()
  return date.getHours() + (date.getMinutes() / 60)
}

let hours = getHours()

// we cache the hours so we don't have to query every time we change the color
setInterval(function () {
  hours = getHours()
}, 5 * 60 * 1000)

function getColorFromImage (image) {
  const scale = Math.min(1, 64 / Math.max(image.naturalWidth, image.naturalHeight))
  const w = Math.max(1, Math.round(image.naturalWidth * scale))
  const h = Math.max(1, Math.round(image.naturalHeight * scale))
  colorExtractorCanvas.width = w
  colorExtractorCanvas.height = h

  const offset = Math.max(1, Math.round(0.00032 * w * h))

  colorExtractorContext.drawImage(image, 0, 0, w, h)

  const data = colorExtractorContext.getImageData(0, 0, w, h).data

  const pixels = {}

  let d, add, sum

  for (let i = 0; i < data.length; i += 4 * offset) {
    if (data[i + 3] < 128) {
      continue
    }
    d = Math.round(data[i] / 5) * 5 + ',' + Math.round(data[i + 1] / 5) * 5 + ',' + Math.round(data[i + 2] / 5) * 5

    add = 1
    sum = data[i] + data[i + 1] + data[i + 2]

    // very dark or light pixels shouldn't be counted as heavily
    if (sum < 310) {
      add = 0.35
    }

    if (sum < 50) {
      add = 0.01
    }

    if (data[i] > 210 || data[i + 1] > 210 || data[i + 2] > 210) {
      add = 0.5 - (0.0001 * sum)
    }

    if (pixels[d]) {
      pixels[d] = pixels[d] + add
    } else {
      pixels[d] = add
    }
  }

  // find the largest pixel set
  let largestPixelSet = null
  let ct = 0

  for (const k in pixels) {
    if (k === '255,255,255' || k === '0,0,0') {
      pixels[k] *= 0.05
    }
    if (pixels[k] > ct) {
      largestPixelSet = k
      ct = pixels[k]
    }
  }

  return largestPixelSet ? largestPixelSet.split(',').map(Number) : null
}

function getColorFromString (str) {
  colorExtractorContext.clearRect(0, 0, 1, 1)
  colorExtractorContext.fillStyle = str
  colorExtractorContext.fillRect(0, 0, 1, 1)
  const rgb = Array.from(colorExtractorContext.getImageData(0, 0, 1, 1).data).slice(0, 3)

  return rgb
}

function getRGBString (c) {
  return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'
}

function getTextColor (bgColor) {
  const obj = {
    r: bgColor[0] / 255,
    g: bgColor[1] / 255,
    b: bgColor[2] / 255
  }
  const output = textColorNN(obj)
  if (output.black > 0.5) {
    return 'black'
  }
  return 'white'
}

function isLowContrast (color) {
  // is this a color that won't change very much when lightened or darkened?
  // TODO is lowContrast the best name for this?
  return color.filter(i => (i > 235 || i < 15)).length === 3
}

function adjustColorForTheme (color) {
  // dim the colors late at night or early in the morning if automatic dark mode is enabled
  const darkMode = settings.get('darkMode')
  const isAuto = (darkMode === undefined || darkMode === true || darkMode >= 0)

  let colorChange = 1
  if (isAuto) {
    if (hours > 20) {
      colorChange = 1.01 / (1 + 0.9 * Math.pow(Math.E, 1.5 * (hours - 22.75)))
    } else if (hours < 6.5) {
      colorChange = 1.04 / (1 + 0.9 * Math.pow(Math.E, -2 * (hours - 5)))
    }
  }

  if (window.isDarkMode) {
    colorChange = Math.min(colorChange, 0.6)
  }

  return [
    Math.round(color[0] * colorChange),
    Math.round(color[1] * colorChange),
    Math.round(color[2] * colorChange)
  ]
}

function createSiteColor (rgb) {
  const adjusted = adjustColorForTheme(rgb)
  return {
    rgb,
    color: getRGBString(adjusted),
    textColor: getTextColor(adjusted),
    isLowContrast: isLowContrast(adjusted)
  }
}

function getPalette (tab, useSiteTheme) {
  if (tab?.private) {
    return { color: defaultColors.private[0], textColor: defaultColors.private[1] }
  }

  if (useSiteTheme) {
    const siteColor = tab?.themeColor || tab?.backgroundColor
    if (siteColor?.rgb) {
      return createSiteColor(siteColor.rgb)
    }
    if (siteColor?.color) {
      return siteColor
    }
  }

  const [color, textColor] = window.isDarkMode ? defaultColors.darkMode : defaultColors.lightMode
  return { color, textColor }
}

function setColor (bg, fg, isLowContrast) {
  document.body.style.setProperty('--theme-background-color', bg)
  document.body.style.setProperty('--theme-foreground-color', fg)

  const backgroundElements = document.getElementsByClassName('theme-background-color')
  const textElements = document.getElementsByClassName('theme-text-color')

  for (let i = 0; i < backgroundElements.length; i++) {
    backgroundElements[i].style.backgroundColor = bg
  }

  for (let i = 0; i < textElements.length; i++) {
    textElements[i].style.color = fg
  }

  if (fg === 'white') {
    document.body.classList.add('dark-theme')
  } else {
    document.body.classList.remove('dark-theme')
  }
  if (isLowContrast) {
    document.body.classList.add('theme-background-low-contrast')
  } else {
    document.body.classList.remove('theme-background-low-contrast')
  }
}

const pendingFavicons = new Map()
const tabStrip = document.getElementById('tabs-inner')
let edgeUpdatePending = false

function updateEdgeColors () {
  const bounds = tabStrip.getBoundingClientRect()
  let left
  let right
  if (tabColor.useSiteTheme && bounds.width > 0) {
    // Use the physical ends of the visible strip, including partially scrolled tabs.
    for (const element of tabStrip.children) {
      const rect = element.getBoundingClientRect()
      if (Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left) < 1) continue
      if (!left || rect.left < left.rect.left) left = { element, rect }
      if (!right || rect.right > right.rect.right) right = { element, rect }
    }
  }

  const style = document.body.style
  const navbarLeft = tabStrip.closest('#navbar').getBoundingClientRect().left
  style.setProperty('--tab-strip-left', (bounds.left - navbarLeft) + 'px')
  style.setProperty('--tab-strip-right', (bounds.right - navbarLeft) + 'px')
  for (const [side, edge] of [['left', left], ['right', right]]) {
    for (const part of ['background', 'foreground']) {
      const property = '--tab-edge-' + side + '-' + part
      const color = edge?.element.style.getPropertyValue('--site-tab-' + part)
      if (color) style.setProperty(property, color)
      else style.removeProperty(property)
    }
  }
}

const tabColor = {
  useSiteTheme: true,
  initialize: function () {
    webviews.bindEvent('page-favicon-updated', function (tabId, favicons) {
      if (!tabs.get(tabId)?.private && favicons.length) {
        tabColor.updateFromImage(favicons[0], tabId)
      }
    })

    webviews.bindEvent('did-change-theme-color', function (tabId, color) {
      tabs.update(tabId, { themeColor: color ? createSiteColor(getColorFromString(color)) : null })
    })

    webviews.bindEvent('did-start-navigation', function (tabId, url, isInPlace, isMainFrame) {
      if (isMainFrame && !isInPlace) {
        pendingFavicons.delete(tabId)
      }
    })

    window.addEventListener('themechange', tabColor.updateAllColors)

    settings.listen('siteTheme', function (value) {
      tabColor.useSiteTheme = value !== false
      tabColor.updateAllColors()
    })

    tabStrip.addEventListener('scroll', tabColor.scheduleEdgeColors, { passive: true })
    new window.ResizeObserver(tabColor.scheduleEdgeColors).observe(tabStrip)
    tabs.on('tab-added', tabColor.scheduleEdgeColors)
    tabs.on('tab-splice', tabColor.scheduleEdgeColors)
    tabs.on('tab-selected', function () {
      tabColor.updateColors()
      tabColor.scheduleEdgeColors()
    })
    tabs.on('tab-updated', function (id, key) {
      if (id === tabs.getSelected() && (key === 'themeColor' || key === 'backgroundColor')) {
        tabColor.updateColors()
      }
    })
    tabs.on('tab-destroyed', function (id) {
      pendingFavicons.delete(id)
      tabColor.scheduleEdgeColors()
    })
  },
  updateFromImage: function (favicon, tabId) {
    const image = document.createElement('img')
    image.crossOrigin = 'anonymous'
    pendingFavicons.set(tabId, image)

    requestIdleCallback(function () {
      if (pendingFavicons.get(tabId) !== image) {
        return
      }
      image.onload = function () {
        if (pendingFavicons.get(tabId) !== image) {
          return
        }
        pendingFavicons.delete(tabId)
        const rgb = getColorFromImage(image)
        tabs.update(tabId, { backgroundColor: rgb ? createSiteColor(rgb) : null })
      }
      image.onerror = function () {
        if (pendingFavicons.get(tabId) === image) {
          pendingFavicons.delete(tabId)
        }
      }
      image.src = favicon
    }, { timeout: 1000 })
  },
  scheduleEdgeColors: function () {
    if (!edgeUpdatePending) {
      edgeUpdatePending = true
      requestAnimationFrame(function () {
        edgeUpdatePending = false
        updateEdgeColors()
      })
    }
  },
  applyTabColor: function (element, tab) {
    element.classList.toggle('site-themed', tabColor.useSiteTheme)
    if (tabColor.useSiteTheme) {
      const palette = getPalette(tab, true)
      element.style.setProperty('--site-tab-background', palette.color)
      element.style.setProperty('--site-tab-foreground', palette.textColor)
    } else {
      element.style.removeProperty('--site-tab-background')
      element.style.removeProperty('--site-tab-foreground')
    }
    tabColor.scheduleEdgeColors()
  },
  updateColors: function () {
    const selected = tabs.getSelected()
    const { color, textColor, isLowContrast } = getPalette(selected && tabs.get(selected), tabColor.useSiteTheme)
    setColor(color, textColor, isLowContrast)
  },
  updateAllColors: function () {
    tabColor.updateColors()
    tabColor.scheduleEdgeColors()
    document.querySelectorAll('#tabs-inner .tab-item').forEach(element => {
      tabColor.applyTabColor(element, tabs.get(element.dataset.tab))
    })
  }
}

module.exports = tabColor
