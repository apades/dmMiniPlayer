import path from 'path'
import { defineConfig } from 'tsup'
import fs from 'fs-extra'
import esbuildMetaUrl from '@chialab/esbuild-plugin-meta-url'
import { manifest } from '../src/manifest'
import packageJson from '../package.json'
import {
  escapeDefineString,
  getChangeLog,
  getDefinesConfig,
  pr,
} from './utils.mjs'
import { inlineImport } from './plugin/inlineImport'
import { isDev, isTest } from './shared'

const version = packageJson.version

export const tsconfig = pr('../tsconfig.json')
export const outDir = pr('../dist')

const chunkJsRe = /^chunk-.+\.js$/
// setting-panel resolves its stylesheet from main.js via import.meta.url
const settingPanelCssRe = /new URL\("\.\/([^"?]+\.css)/

/** Files the page or content-script import() must load. Keep this list minimal. */
export function getProdWebAccessibleResources() {
  const chunks = fs.readdirSync(outDir).filter((name) => chunkJsRe.test(name))
  const settingPanelCss = fs
    .readFileSync(pr(outDir, 'main.js'), 'utf8')
    .match(settingPanelCssRe)?.[1]
  if (!settingPanelCss) {
    throw new Error('missing setting panel css href in main.js')
  }
  const resources = [
    'main.js',
    'clogInject.js',
    'css.css',
    'assets/lib/protobuf.js',
    settingPanelCss,
    ...chunks,
  ]
  for (const resource of resources) {
    if (!fs.existsSync(pr(outDir, resource))) {
      throw new Error(`missing web accessible resource: ${resource}`)
    }
  }
  return resources
}

const envFileName = isDev ? 'dev' : 'prod'

export const shareConfig = {
  esbuildPlugins: [inlineImport({}), (esbuildMetaUrl as any)({})],
  esbuildOptions(options, ctx) {
    options.alias ??= {}
    Object.assign(options.alias, {
      '@root': pr('../src'),
      '@pkgs': pr('../packages'),
      // react: 'preact/compat',
      // 'react-dom/test-utils': 'preact/test-utils',
      // 'react-dom': 'preact/compat', // 必须放在 test-utils 下面
      // 'react/jsx-runtime': 'preact/jsx-runtime',
    })
    options.charset = 'utf8'
  },
  outExtension({ format }) {
    return {
      js: `.js`,
    }
  },
  target: 'esnext',
  tsconfig,
  format: 'esm',
  clean: true,
  shims: true,
  // save sourcemap + source code in dev/test mode
  sourcemap: isDev || isTest ? 'inline' : false,
  minify: !isDev && !isTest,
  outDir,
  entry: {
    background: pr('../src/background/index.ts'),
    // 包含player的cs
    main: pr('../src/contents/main.ts'),
    // ---- entry -----
    'entry-inject-top': pr(`../src/entry/entry-inject-top.${envFileName}.ts`),
    'entry-inject-all-frames-top': pr(
      `../src/entry/entry-inject-all-frames-top.${envFileName}.ts`,
    ),
    'entry-all-frames': pr(`../src/entry/entry-all-frames.${envFileName}.ts`),
    'entry-init-ext-config': pr(`../src/entry/entry-init-ext-config.ts`),
    // ---- entry -----
    // 修改cs的clog脚本
    clogInject: pr('../src/contents/clogInject.ts'),
    // popup的脚本
    popup: pr('../src/popup/index.tsx'),
    css: pr('../src/style/index.ts'),
  },
  noExternal: [/(.*)/],
  async onSuccess() {
    const locales = fs.readdirSync(pr('../src/locales-ext'))
    locales.forEach((locale) => {
      if (locale === '.translated.json') return
      fs.copySync(
        pr('../src/locales-ext', locale),
        pr(outDir, `./_locales/${locale.replace('.json', '')}/messages.json`),
      )
    })
    fs.copySync(pr('../assets'), pr(outDir, './assets'))

    manifest.web_accessible_resources = isDev
      ? [
          {
            resources: fs.readdirSync(pr(outDir)),
            matches: ['<all_urls>'],
          },
          {
            resources: ['assets/icon.png'],
            matches: ['<all_urls>'],
          },
          ...(manifest.web_accessible_resources ?? []),
        ]
      : [
          {
            resources: getProdWebAccessibleResources(),
            matches: ['<all_urls>'],
          },
        ]

    if (isDev) {
      manifest.permissions?.push('scripting', 'declarativeNetRequest')
      // YouTube's CSP blocks the Vite dev server. Dev builds only.
      const rulesFile = 'dev-strip-csp.json'
      fs.writeJSONSync(pr(outDir, rulesFile), [
        {
          id: 1,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'content-security-policy', operation: 'remove' },
              {
                header: 'content-security-policy-report-only',
                operation: 'remove',
              },
            ],
          },
          condition: {
            urlFilter: '*',
            resourceTypes: ['main_frame', 'sub_frame'],
          },
        },
      ])
      manifest.declarative_net_request = {
        rule_resources: [
          { id: 'dev_strip_csp', enabled: true, path: rulesFile },
        ],
      }
    }
    fs.writeJSONSync(pr(outDir, './manifest.json'), manifest, { spaces: 2 })

    const popupHtmlFile = pr('../src/popup/index.html')
    const popupHtmlText = fs
      .readFileSync(popupHtmlFile, 'utf-8')
      .replace(
        '<script src="./index.tsx" type="module"></script>',
        '<script src="./popup.js" type="module"></script>',
      )
    fs.writeFileSync(pr(outDir, './popup.html'), popupHtmlText, 'utf-8')
  },
  define: {
    'process.env.NODE_ENV': process.env.NODE_ENV
      ? `"${process.env.NODE_ENV}"`
      : '"development"',
    ...getDefinesConfig(envFileName, {
      upgrade_en: escapeDefineString(getChangeLog(version) ?? ''),
      upgrade_zh: escapeDefineString(getChangeLog(version, 'zh') ?? ''),
      version,
    }),
  },
  platform: 'browser',
} satisfies Parameters<typeof defineConfig>[0]

export { manifest }
