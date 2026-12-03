import { defineConfig } from 'tsup'
import fs from 'fs-extra'
import { omit } from '@root/utils'
import { copyOrtAssets, manifest, outDir, shareConfig } from './shared.tsup'
import { pr, writeExtPage } from './utils.mjs'
import { isDev } from './shared'
import { outputListener } from './plugin/outputListener'

export default defineConfig({
  ...omit(shareConfig, ['onSuccess']),
  esbuildPlugins: [...shareConfig.esbuildPlugins, outputListener()],
  async onSuccess() {
    fs.copySync(
      pr('../node_modules/@apad/setting-panel/lib/index.css'),
      pr(outDir, './setting-panel.css'),
    )
    await shareConfig.onSuccess?.()
    copyOrtAssets()
    manifest.web_accessible_resources = [
      {
        resources: fs.readdirSync(pr(outDir)),
        matches: ['<all_urls>'],
      },
      {
        resources: ['assets/icon.png'],
        matches: ['<all_urls>'],
      },
    ]

    manifest.permissions?.push('scripting')
    fs.writeJSONSync(pr(outDir, './manifest.json'), manifest, { spaces: 2 })
    writeExtPage(outDir, 'stt-download.html', 'stt-download.js')
    writeExtPage(outDir, 'stt-dir-picker.html', 'stt-dir-picker.js')
  },
  entry: {
    ...omit(shareConfig.entry, ['entry-all-frames']),
    'inject-top': pr('../src/contents/inject-top.ts'),
    'inject-all-frames-top': pr('../src/contents/inject-all-frames-top.ts'),
  },
  treeshake: false,
  minify: false,
  watch: true,
  splitting: false,
  clean: false,
})
