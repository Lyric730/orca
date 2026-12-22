// Standalone Persistant ADE desktop build.
// Keep this override separate from the official Orca release config so an ADE
// installer cannot silently reuse the official app identity or updater feed.
const official = require('./electron-builder.config.cjs')

module.exports = {
  ...official,
  appId: 'com.stablyai.persistant',
  productName: 'Persistant',
  protocols: [{ name: 'Orca', schemes: ['orca'] }],
  publish: null,
  win: {
    ...official.win,
    executableName: 'Persistant',
    artifactName: 'Persistant-Setup.${ext}'
  },
  nsis: {
    ...official.nsis,
    artifactName: 'Persistant-Setup.${ext}',
    shortcutName: '${productName}',
    uninstallDisplayName: '${productName}'
  }
}
