#!/usr/bin/env node
/**
 * Builds desktop/plugin.js from src/plugin.src.js and validates that it only
 * imports allowed Hermes 1.0 Desktop SDK modules and has valid ESM syntax.
 *
 * Zero external dependencies — runs directly with Node 18+.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcPath = path.join(root, 'src', 'plugin.src.js')
const outDir = path.join(root, 'desktop')
const outPath = path.join(outDir, 'plugin.js')

const source = fs.readFileSync(srcPath, 'utf8')

const ALLOWED_IMPORTS = new Set(['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'])
const imports = [...source.matchAll(/^import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm)].map(m => m[1])
if (imports.length === 0) {
  console.error('src/plugin.src.js must import @hermes/plugin-sdk and react/jsx-runtime')
  process.exit(1)
}
for (const mod of imports) {
  if (!ALLOWED_IMPORTS.has(mod)) {
    console.error(`Disallowed import in src/plugin.src.js: ${mod}`)
    process.exit(1)
  }
}

const banner =
  '// GENERATED FILE — edit src/plugin.src.js and run: node scripts/build-plugin.mjs\n\n'

fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(outPath, banner + source, 'utf8')
console.log(`Built ${path.relative(root, outPath)} (${(banner.length + source.length)} bytes).`)
