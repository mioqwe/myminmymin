const path = require('path')
const { execFileSync } = require('child_process')
const { Arch } = require('electron-builder')

const { version } = require('../package.json')
const createPackage = require('./createPackage.js')

async function buildMac () {
  const platform = process.argv.find(arg => arg.startsWith('--platform='))?.split('=')[1]
  const arch = { x86: Arch.x64, arm64: Arch.arm64 }[platform]
  if (arch === undefined) {
    throw new Error('Specify --platform=x86 or --platform=arm64')
  }

  const packagePath = await createPackage('mac', { arch })
  const bundle = path.join(packagePath, 'Min.app')
  const archive = path.join('dist', 'app', 'min-v' + version + '-mac-' + platform + '.zip')

  // Flipping Electron's fuses invalidates the original signature. Ad-hoc
  // signing restores a valid local signature but does not notarize the app.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' })
  // Preserve the framework symlinks and permissions inside the app bundle.
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive], { stdio: 'inherit' })
}

buildMac().catch(error => {
  console.error(error)
  process.exitCode = 1
})
