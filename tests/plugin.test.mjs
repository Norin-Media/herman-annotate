import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const builtPath = path.join(root, 'desktop', 'plugin.js')

test('built desktop/plugin.js exists and only imports allowed Hermes SDK modules', () => {
  const code = fs.readFileSync(builtPath, 'utf8')
  const imports = [...code.matchAll(/^import\s+[\s\S]*?from\s+['"]([^'"]+)['"]/gm)].map(m => m[1])
  assert.ok(imports.length >= 2)
  for (const mod of imports) {
    assert.ok(
      mod === '@hermes/plugin-sdk' || mod === 'react' || mod === 'react/jsx-runtime',
      `Disallowed import: ${mod}`
    )
  }
  assert.ok(!code.includes('window.hermesDesktop'), 'Must not access window.hermesDesktop directly')
  assert.ok(!code.includes('data-slot'), 'Must not scrape Hermes app DOM')
})

test('built desktop/plugin.js includes en and sv locales, TTL presets, AES-256-GCM export, and settings', () => {
  const code = fs.readFileSync(builtPath, 'utf8')
  assert.match(code, /const PLUGIN_ID = 'herman-annotate'/)
  assert.match(code, /SIDEBAR_NAV_AREA/)
  assert.match(code, /ROUTES_AREA/)
  assert.match(code, /registerSettingsPage/)
  assert.match(code, /ttl2h:\s*'2 hours'/)
  assert.match(code, /ttl2h:\s*'2 timmar'/)
  assert.match(code, /AES-256-GCM/)
  assert.match(code, /paddingTop:\s*isDesktopAppRuntime\(\)\s*\?\s*'3\.25rem'\s*:\s*'1\.25rem'/)
})
