import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const EXTS = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']
const INDEXES = ['index.ts', 'index.tsx', 'index.js', 'index.mjs']

function typeKey(name, isType) {
  return isType ? `type:${name}` : name
}

function resolveModule(fromFile, specifier) {
  let base
  if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(fromFile), specifier)
  } else if (specifier.startsWith('@root/')) {
    base = path.resolve(ROOT, 'src', specifier.slice(6))
  } else if (specifier.startsWith('@pkgs/')) {
    base = path.resolve(ROOT, 'packages', specifier.slice(6))
  } else {
    // shortcut: bare package export * is unused here, add node_modules resolve if that appears
    return null
  }

  for (const ext of EXTS) {
    const file = base + ext
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file
  }
  if (fs.existsSync(base) && fs.statSync(base).isDirectory()) {
    for (const index of INDEXES) {
      const file = path.join(base, index)
      if (fs.existsSync(file)) return file
    }
  }
  return null
}

function scriptKind(file) {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (file.endsWith('.js') || file.endsWith('.mjs') || file.endsWith('.cjs')) {
    return ts.ScriptKind.JS
  }
  return ts.ScriptKind.TS
}

function addDeclNames(names, node) {
  if (ts.isVariableStatement(node)) {
    for (const decl of node.declarationList.declarations) {
      collectBinding(names, decl.name, false)
    }
    return
  }
  if (
    (ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isModuleDeclaration(node)) &&
    node.name
  ) {
    const isType =
      ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)
    names.add(typeKey(node.name.text, isType))
  }
}

function collectBinding(names, name, isType) {
  if (ts.isIdentifier(name)) {
    names.add(typeKey(name.text, isType))
    return
  }
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) collectBinding(names, el.name, isType)
    }
  }
}

export function collectExportNames(file, seen = new Set()) {
  const names = new Set()
  if (!file || seen.has(file) || !fs.existsSync(file)) return names
  seen.add(file)

  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  )

  for (const stmt of source.statements) {
    if (ts.isExportAssignment(stmt)) {
      names.add('default')
      continue
    }
    if (ts.isExportDeclaration(stmt)) {
      const isType = stmt.isTypeOnly
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const spec of stmt.exportClause.elements) {
          names.add(typeKey(spec.name.text, isType || spec.isTypeOnly))
        }
        continue
      }
      if (stmt.exportClause && ts.isNamespaceExport(stmt.exportClause)) {
        names.add(stmt.exportClause.name.text)
        continue
      }
      if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const remote = resolveModule(file, stmt.moduleSpecifier.text)
        for (const name of collectExportNames(remote, seen)) {
          if (name !== 'default') names.add(name)
        }
      }
      continue
    }

    const flags = ts.getCombinedModifierFlags(stmt)
    if ((flags & ts.ModifierFlags.Export) === 0) continue
    if (flags & ts.ModifierFlags.Default) names.add('default')
    else addDeclNames(names, stmt)
  }
  return names
}

function addNamed(map, name, node, isType) {
  const key = typeKey(name, isType)
  const nodes = map.get(key) ?? []
  nodes.push(node)
  map.set(key, nodes)
}

function scopeOf(node) {
  let parent = node.parent
  while (parent) {
    if (parent.type === 'TSModuleBlock') return parent
    parent = parent.parent
  }
  return 'root'
}

function isOverload(node) {
  const decl =
    node.type === 'ExportDefaultDeclaration' ? node.declaration : node.parent
  return (
    decl?.type === 'TSDeclareFunction' ||
    (decl?.type === 'FunctionDeclaration' && decl.body == null)
  )
}

const exportRule = {
  meta: {
    type: 'problem',
    messages: {
      noNamed: "No named exports found in module '{{module}}'.",
      multiDefault: 'Multiple default exports.',
      multiNamed: "Multiple exports of name '{{name}}'.",
    },
  },
  create(context) {
    const scopes = new Map()
    const filename = context.filename ?? context.physicalFilename
    const namedOf = (node) => {
      const scope = scopeOf(node)
      if (!scopes.has(scope)) scopes.set(scope, new Map())
      return scopes.get(scope)
    }

    return {
      ExportDefaultDeclaration(node) {
        addNamed(namedOf(node), 'default', node, false)
      },
      ExportSpecifier(node) {
        const parent = node.parent
        const isType =
          parent?.exportKind === 'type' || node.exportKind === 'type'
        addNamed(
          namedOf(node),
          node.exported.name ?? node.exported.value,
          node,
          isType,
        )
      },
      ExportNamedDeclaration(node) {
        if (!node.declaration) return
        const decl = node.declaration
        const isTypeDecl =
          node.exportKind === 'type' ||
          decl.type === 'TSTypeAliasDeclaration' ||
          decl.type === 'TSInterfaceDeclaration' ||
          decl.kind === 'type'
        const named = namedOf(node)
        if (decl.id?.name) addNamed(named, decl.id.name, decl.id, isTypeDecl)
        if (decl.declarations) {
          for (const item of decl.declarations) {
            if (item.id?.name)
              addNamed(named, item.id.name, item.id, isTypeDecl)
          }
        }
      },
      ExportAllDeclaration(node) {
        if (!node.source || node.exported) return
        const remoteFile = resolveModule(filename, node.source.value)
        if (!remoteFile) return
        const remote = collectExportNames(remoteFile)
        remote.delete('default')
        remote.delete('type:default')
        if (remote.size === 0) {
          context.report({
            node: node.source,
            messageId: 'noNamed',
            data: { module: node.source.value },
          })
          return
        }
        const named = namedOf(node)
        for (const key of remote) {
          const isType = key.startsWith('type:')
          addNamed(named, isType ? key.slice(5) : key, node, isType)
        }
      },
      'Program:exit'() {
        for (const named of scopes.values()) {
          for (const [key, nodes] of named) {
            const kept = nodes.filter((node) => !isOverload(node))
            if (kept.length <= 1) continue
            const isDefault = key === 'default'
            const name = key.replace(/^type:/, '')
            for (const node of kept) {
              context.report({
                node,
                messageId: isDefault ? 'multiDefault' : 'multiNamed',
                data: isDefault ? undefined : { name },
              })
            }
          }
        }
      },
    }
  },
}

export default {
  meta: { name: 'import-export' },
  rules: { export: exportRule },
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const names = collectExportNames(
    path.resolve(ROOT, 'src/core/danmaku/DanmakuEngine/types.ts'),
  )
  console.assert(names.has('type:DanmakuMoveType'), 'type export missing')
  console.assert(
    collectExportNames(path.resolve(ROOT, 'src/store/config/base.tsx')).has(
      'videoBorderType',
    ),
    'value export missing',
  )
}
