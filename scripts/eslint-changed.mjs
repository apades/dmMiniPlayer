import { execFileSync, spawnSync } from 'child_process'
import fs from 'fs'
import { createRequire } from 'module'
import path from 'path'

const LINT_EXT = /\.(?:[cm]?[jt]s|[jt]sx)$/

// -z keeps paths unquoted; renames are emitted as "R  new\0old\0".
function changedFiles() {
  const out = execFileSync(
    'git',
    ['status', '--porcelain', '-z', '--untracked-files=all'],
    { encoding: 'utf-8' },
  )
  const entries = out.split('\0')
  const files = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (!entry) continue
    const status = entry.slice(0, 2)
    files.push(entry.slice(3))
    if (status.includes('R') || status.includes('C')) i++
  }
  return files.filter((file) => LINT_EXT.test(file) && fs.existsSync(file))
}

const files = changedFiles()
if (files.length === 0) {
  console.log('No changed files to lint')
  process.exit(0)
}

// Run eslint's bin with node directly so Windows needs no shell and paths with spaces survive.
const eslintBin = path.join(
  path.dirname(createRequire(import.meta.url).resolve('eslint/package.json')),
  'bin/eslint.js',
)
const result = spawnSync(
  process.execPath,
  [eslintBin, '--fix', '--no-warn-ignored', ...process.argv.slice(2), ...files],
  { stdio: 'inherit' },
)
process.exit(result.status ?? 1)
