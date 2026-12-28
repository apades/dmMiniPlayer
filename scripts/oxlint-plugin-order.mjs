import { isBuiltin } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const INDEX = new Set(['.', './', './index', './index.js'])

export function importRank(specifier) {
  if (INDEX.has(specifier)) return 4
  if (specifier === '..' || specifier.startsWith('../')) return 2
  if (specifier.startsWith('./')) return 3
  const bare = specifier.startsWith('node:') ? specifier.slice(5) : specifier
  if (specifier.startsWith('node:') || isBuiltin(specifier) || isBuiltin(bare)) {
    return 0
  }
  return 1
}

function assignedImports(nodes) {
  return nodes.filter(
    (stmt) => stmt.type === 'ImportDeclaration' && stmt.specifiers.length > 0,
  )
}

function afterImportLine(source, node) {
  let end = node.range[1]
  while (end < source.length && (source[end] === ' ' || source[end] === '\t')) {
    end++
  }
  if (source[end] === '\r') end++
  if (source[end] === '\n') end++
  return end
}

function importChunk(source, imports, index) {
  return source.slice(imports[index].range[0], afterImportLine(source, imports[index]))
}

const orderRule = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    messages: {
      order: '`{{second}}` import should occur before import of `{{first}}`',
    },
  },
  create(context) {
    return {
      Program(program) {
        // Match import-x default: ignore side-effect imports.
        const imports = assignedImports(program.body)
        if (imports.length < 2) return

        let previous = imports[0]
        for (const current of imports.slice(1)) {
          if (importRank(current.source.value) < importRank(previous.source.value)) {
            const cut = program.body.findIndex(
              (stmt) => stmt.type !== 'ImportDeclaration',
            )
            const leadingNodes = cut === -1 ? program.body : program.body.slice(0, cut)
            const canFix =
              leadingNodes.length === imports.length &&
              leadingNodes.every((stmt, index) => stmt === imports[index])
            context.report({
              node: current,
              messageId: 'order',
              data: {
                first: previous.source.value,
                second: current.source.value,
              },
              fix: canFix
                ? (fixer) => {
                    const source = context.sourceCode.text
                    const ranked = imports.map((node, index) => ({
                      index,
                      rank: importRank(node.source.value),
                      text: importChunk(source, imports, index),
                    }))
                    ranked.sort((a, b) => a.rank - b.rank || a.index - b.index)
                    return fixer.replaceTextRange(
                      [
                        imports[0].range[0],
                        afterImportLine(source, imports[imports.length - 1]),
                      ],
                      ranked.map((item) => item.text).join(''),
                    )
                  }
                : undefined,
            })
          }
          previous = current
        }
      },
    }
  },
}

export default {
  meta: { name: 'import-order' },
  rules: { order: orderRule },
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  console.assert(importRank('node:fs') === 0, 'node: builtin')
  console.assert(importRank('fs') === 0, 'bare builtin')
  console.assert(importRank('react') === 1, 'external')
  console.assert(importRank('@root/utils') === 1, 'alias external')
  console.assert(importRank('../a') === 2, 'parent')
  console.assert(importRank('./a') === 3, 'sibling')
  console.assert(importRank('./index') === 4, 'index')
}
