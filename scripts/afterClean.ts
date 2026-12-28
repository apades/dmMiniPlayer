import fs from 'fs-extra'
import { manifest } from '../src/manifest'
import { getProdWebAccessibleResources, outDir } from './shared.tsup'
import { pr } from './utils.mjs'

const resources = getProdWebAccessibleResources()
if (
  resources.includes('assets/icon.png') ||
  resources.includes('assets/icon128.png')
) {
  throw new Error('icon files must stay off web_accessible_resources')
}
const mainJs = fs.readFileSync(pr(outDir, 'main.js'), 'utf8')
if (!mainJs.includes('data:image/png;base64,')) {
  throw new Error('float button icon must be inlined as a data URL')
}
const settingPanelCss = resources.find(
  (name) => name.endsWith('.css') && name !== 'css.css',
)
if (!settingPanelCss || !mainJs.includes(settingPanelCss)) {
  throw new Error('setting panel css must be web accessible')
}

manifest.web_accessible_resources = [
  {
    resources,
    matches: ['<all_urls>'],
  },
]
fs.writeJSONSync(pr(outDir, './manifest.json'), manifest, { spaces: 2 })
