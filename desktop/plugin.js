// GENERATED FILE — edit src/plugin.src.js and run: node scripts/build-plugin.mjs

/**
 * Herman Annotate — Hermes 1.0 Desktop & Web UI Plugin.
 *
 * Plain ESM loaded uncompiled by Hermes 1.0: only imports from
 * `@hermes/plugin-sdk`, `react`, and `react/jsx-runtime`.
 * Uses Hermes theme variables (`var(--ui-*)`) and zero DOM scraping.
 */

import {
  Badge,
  Button,
  Codicon,
  ConfirmDialog,
  EmptyState,
  host,
  icons,
  Input,
  openExternalLink,
  PALETTE_AREA,
  PanelHeader,
  ROUTES_AREA,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  SIDEBAR_NAV_AREA,
  Skeleton,
  Textarea,
  useGatewayActivationEpoch,
  useQuery,
  useQueryClient
} from '@hermes/plugin-sdk'
import { useEffect, useMemo, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const PLUGIN_ID = 'herman-annotate'
const ROUTE_PATH = '/herman-annotate'

const TTL_PRESETS = ['2h', '24h', '48h', '7d']

const COPY = {
  en: {
    title: 'Herman Annotate',
    subtitle: 'Visual website annotations via Chrome — platform-agnostic for Hermes 1.0',
    addSite: 'Add website',
    refresh: 'Refresh',
    tabSites: 'Websites',
    tabSync: 'Sync & Devices',
    tabJobs: 'Activity',
    tabSettings: 'Settings',
    kpiSites: 'Websites',
    kpiDevices: 'Paired browsers',
    kpiRounds: 'Recent rounds',
    listenerOnline: 'Listener active',
    listenerOffline: 'Listener offline',
    endpointLabel: 'Endpoint',
    noSitesTitle: 'No websites connected yet',
    noSitesDesc:
      'Add your first website (with staging and/or live URLs and editing instructions), then export a secure .herman file for Chrome.',
    edit: 'Edit',
    delete: 'Delete',
    exportHerman: 'Export .herman',
    instructions: 'Site instructions',
    noInstructions: 'No site-specific instructions yet — Hermes will use the bundled visual-edit workflow.',
    linkedSkills: 'Linked skills',
    devicesCount: n => `${n} paired`,
    pendingInvitesCount: n => `${n} pending`,
    envStaging: 'Staging',
    envLive: 'Live',
    envCustom: 'Custom',
    policyAllow: 'Direct edits',
    policyConfirm: 'Confirm first',
    policyReadonly: 'Read-only',
    siteFormAdd: 'Add website',
    siteFormEdit: 'Edit website',
    siteName: 'Website name',
    siteNamePh: 'e.g. Acme Dental Clinic',
    siteDesc: 'Short description (optional)',
    siteDescPh: 'e.g. Main marketing site & campaign pages',
    environments: 'Environments (Staging / Live)',
    addEnv: 'Add environment',
    envLabelPh: 'Label (e.g. Staging)',
    envUrlPh: 'https://staging.example.com',
    instructionsLabel: 'Site editing instructions (Markdown)',
    instructionsHint:
      'Platform-agnostic: describe how Hermes should inspect, edit, verify, and publish this website (MCP, REST API, Git, SSH, WordPress, Astro, Shopify, OpenCart, etc.).',
    insertTemplate: 'Insert starter example:',
    tplGit: 'Git / Astro / Static',
    tplMcp: 'MCP / CMS',
    tplApi: 'REST / E-commerce',
    skillsLabel: 'Linked Hermes skills (optional)',
    skillsHint: 'The built-in herman-annotate:visual-edit skill is always included. Pick extra skills installed in this Hermes agent:',
    customSkillPh: 'Add skill name + Enter',
    saveSite: 'Save website',
    cancel: 'Cancel',
    exportTitle: 'Export secure .herman pairing file',
    exportDesc:
      'Generate a single-use, time-limited .herman file to pair one Chrome browser with this website. No API keys or CMS credentials are ever placed in the file.',
    selectEnvs: 'Authorized environments',
    selectTtl: 'File validity (expiration)',
    ttl2h: '2 hours',
    ttl24h: '24 hours',
    ttl48h: '48 hours',
    ttl7d: '7 days',
    deviceLabel: 'Browser / recipient label (optional)',
    deviceLabelPh: 'e.g. Claes Chrome (work)',
    encryptLabel: 'Protect with one-time passcode (AES-256-GCM)',
    encryptHint:
      'Recommended when sending the .herman file over email or chat. Share the passcode over a separate channel (e.g. SMS).',
    generateAndDownload: 'Generate & download .herman',
    generating: 'Generating…',
    exportReadyTitle: '.herman file ready',
    passcodeLabel: 'One-time decryption passcode (shown once)',
    copyCode: 'Copy passcode',
    copied: 'Copied!',
    downloadAgain: 'Download .herman again',
    close: 'Close',
    expiresAt: 'Expires',
    pendingInvites: 'Pending & recent .herman invites',
    pairedDevices: 'Paired Chrome browsers',
    noInvites: 'No invites created yet.',
    noDevices: 'No Chrome browsers paired yet. Export a .herman file from a website card to pair.',
    revoke: 'Revoke',
    revoked: 'Revoked',
    active: 'Active',
    pending: 'Pending',
    redeemed: 'Redeemed',
    expired: 'Expired',
    encryptedBadge: 'AES-256-GCM',
    plainBadge: 'Single-use',
    lastSeen: 'Last active',
    never: 'Never',
    noJobsTitle: 'No annotation rounds yet',
    noJobsDesc: 'Pair a website with the Herman Annotate Chrome extension and submit your first visual annotation round.',
    statusAccepted: 'Queued',
    statusWorking: 'Working',
    statusDone: 'Done',
    statusError: 'Error',
    openPage: 'Open page',
    settingsTitle: 'Connection & security settings',
    publicUrlLabel: 'Public HTTPS endpoint URL (for VPS / remote Chrome)',
    publicUrlHint:
      'Leave blank to use localhost (http://127.0.0.1:8787) on this machine. On a VPS, enter your reverse-proxied HTTPS address (e.g. https://annotate.example.com).',
    bindHostLabel: 'Local bind host',
    bindPortLabel: 'Local bind port',
    defaultTtlLabel: 'Default .herman validity (hours)',
    maxAttachmentLabel: 'Max image upload (MiB)',
    trustProxyLabel: 'Trust reverse proxy headers (X-Forwarded-For / CF-Connecting-IP)',
    languageLabel: 'Interface language',
    langAuto: 'Auto',
    langEn: 'English',
    langSv: 'Svenska',
    saveSettings: 'Save settings',
    settingsSaved: 'Settings saved.',
    restartHint: 'Note: Changing bind host or port takes effect on next Hermes gateway restart.',
    confirmDeleteSiteTitle: 'Delete website?',
    confirmDeleteSiteDesc:
      'This immediately revokes all paired Chrome browsers and pending .herman invites for this website.',
    confirmRevokeDeviceTitle: 'Revoke browser access?',
    confirmRevokeDeviceDesc:
      'This Chrome browser will immediately lose permission to submit annotations or poll jobs for this website.',
    backendUnavailableTitle: 'Herman Annotate backend not enabled yet',
    backendUnavailableDesc:
      'Enable the herman-annotate plugin in Hermes (plugins.enabled) so /api/plugins/herman-annotate/ is active.'
  },
  sv: {
    title: 'Herman Annotate',
    subtitle: 'Visuella webbplatsändringar via Chrome — helt plattformsoberoende för Hermes 1.0',
    addSite: 'Lägg till webbsida',
    refresh: 'Uppdatera',
    tabSites: 'Webbsidor',
    tabSync: 'Synk & Enheter',
    tabJobs: 'Aktivitet',
    tabSettings: 'Inställningar',
    kpiSites: 'Webbsidor',
    kpiDevices: 'Parade webbläsare',
    kpiRounds: 'Senaste rundor',
    listenerOnline: 'Lyssnare aktiv',
    listenerOffline: 'Lyssnare ej nåbar',
    endpointLabel: 'Adress',
    noSitesTitle: 'Inga webbsidor tillagda ännu',
    noSitesDesc:
      'Lägg till din första webbsida (med staging- och/eller live-URL och instruktioner), och exportera sedan en säker .herman-fil för Chrome.',
    edit: 'Redigera',
    delete: 'Ta bort',
    exportHerman: 'Exportera .herman',
    instructions: 'Sajtinstruktioner',
    noInstructions: 'Inga sajtspecifika instruktioner angivna ännu — Hermes använder grundskillen visual-edit.',
    linkedSkills: 'Kopplade skills',
    devicesCount: n => `${n} parad${n === 1 ? '' : 'e'}`,
    pendingInvitesCount: n => `${n} väntande`,
    envStaging: 'Staging',
    envLive: 'Live',
    envCustom: 'Anpassad',
    policyAllow: 'Direkt ändring',
    policyConfirm: 'Bekräfta först',
    policyReadonly: 'Endast granskning',
    siteFormAdd: 'Lägg till webbsida',
    siteFormEdit: 'Redigera webbsida',
    siteName: 'Webbsidans namn',
    siteNamePh: 't.ex. Herman Tandvård',
    siteDesc: 'Kort beskrivning (valfritt)',
    siteDescPh: 't.ex. Huvudwebbplats eller kampanjsida',
    environments: 'Miljöer (Staging / Live)',
    addEnv: 'Lägg till miljö',
    envLabelPh: 'Etikett (t.ex. Staging)',
    envUrlPh: 'https://staging.exempel.se',
    instructionsLabel: 'Instruktioner & arbetsflöde för webbsidan (Markdown)',
    instructionsHint:
      'Helt plattformsoberoende: beskriv hur Hermes ska läsa, ändra, verifiera och publicera just denna webbsida (MCP, REST-API, Git, SSH, WordPress, Astro, Shopify, OpenCart m.m.).',
    insertTemplate: 'Infoga startexempel:',
    tplGit: 'Git / Astro / Statisk',
    tplMcp: 'MCP / CMS',
    tplApi: 'REST / E-handel',
    skillsLabel: 'Kopplade Hermes-skills (valfritt)',
    skillsHint:
      'Pluginets egen skill herman-annotate:visual-edit ingår alltid. Välj gärna extra skills som finns i din Hermes-agent:',
    customSkillPh: 'Lägg till skill-namn + Enter',
    saveSite: 'Spara webbsida',
    cancel: 'Avbryt',
    exportTitle: 'Exportera säker .herman-synkfil',
    exportDesc:
      'Skapa en engångs- och tidsbegränsad .herman-fil för att koppla en Chrome-webbläsare till den här webbsidan. Inga API-nycklar eller CMS-inloggningar läggs i filen.',
    selectEnvs: 'Behöriga miljöer',
    selectTtl: 'Giltighetstid för filen',
    ttl2h: '2 timmar',
    ttl24h: '24 timmar',
    ttl48h: '48 timmar',
    ttl7d: '7 dagar',
    deviceLabel: 'Etikett för webbläsare / mottagare (valfritt)',
    deviceLabelPh: 't.ex. Claes Chrome (kontor)',
    encryptLabel: 'Skydda filen med engångskod (AES-256-GCM)',
    encryptHint:
      'Rekommenderas när du skickar .herman-filen via mejl eller chatt. Skicka koden via en separat kanal (t.ex. SMS).',
    generateAndDownload: 'Skapa & ladda ner .herman',
    generating: 'Skapar…',
    exportReadyTitle: '.herman-filen är klar',
    passcodeLabel: 'Engångskod för dekryptering (visas bara nu)',
    copyCode: 'Kopiera kod',
    copied: 'Kopierad!',
    downloadAgain: 'Ladda ner .herman igen',
    close: 'Stäng',
    expiresAt: 'Giltig till',
    pendingInvites: 'Väntande & senaste .herman-inbjudningar',
    pairedDevices: 'Parade Chrome-webbläsare',
    noInvites: 'Inga inbjudningar skapade ännu.',
    noDevices: 'Inga Chrome-webbläsare parade ännu. Exportera en .herman-fil från ett webbsidokort.',
    revoke: 'Återkalla',
    revoked: 'Återkallad',
    active: 'Aktiv',
    pending: 'Väntande',
    redeemed: 'Använd',
    expired: 'Utgången',
    encryptedBadge: 'AES-256-GCM',
    plainBadge: 'Engångsfil',
    lastSeen: 'Senast aktiv',
    never: 'Aldrig',
    noJobsTitle: 'Inga annoteringsrundor ännu',
    noJobsDesc: 'Koppla en webbsida med Chrome-tillägget Herman Annotate och skicka din första visuella ändring.',
    statusAccepted: 'I kö',
    statusWorking: 'Arbetar',
    statusDone: 'Klar',
    statusError: 'Fel',
    openPage: 'Öppna sida',
    settingsTitle: 'Anslutnings- & säkerhetsinställningar',
    publicUrlLabel: 'Publik HTTPS-adress (för VPS / fjärr-Chrome)',
    publicUrlHint:
      'Lämna tomt för lokal körning (http://127.0.0.1:8787) på samma dator. På en VPS anger du din reverse-proxade HTTPS-adress (t.ex. https://annotate.mittforetag.se).',
    bindHostLabel: 'Lokal bind-adress',
    bindPortLabel: 'Lokal port',
    defaultTtlLabel: 'Standardgiltighetstid för .herman (timmar)',
    maxAttachmentLabel: 'Max storlek per bilaga (MiB)',
    trustProxyLabel: 'Lita på reverse proxy-headers (X-Forwarded-For / CF-Connecting-IP)',
    languageLabel: 'Språk i gränssnittet',
    langAuto: 'Automatisk',
    langEn: 'English',
    langSv: 'Svenska',
    saveSettings: 'Spara inställningar',
    settingsSaved: 'Inställningar sparade.',
    restartHint: 'Obs: Ändring av bind-adress eller port gäller efter omstart av Hermes gateway.',
    confirmDeleteSiteTitle: 'Ta bort webbsida?',
    confirmDeleteSiteDesc:
      'Alla parade Chrome-webbläsare och oanvända .herman-inbjudningar för denna webbsida återkallas omedelbart.',
    confirmRevokeDeviceTitle: 'Återkalla webbläsarens åtkomst?',
    confirmRevokeDeviceDesc:
      'Denna Chrome-webbläsare tappar omedelbart behörighet att skicka annoteringar och läsa jobbstatus.',
    backendUnavailableTitle: 'Herman Annotate-backend är inte aktiverad ännu',
    backendUnavailableDesc:
      'Aktivera pluginet herman-annotate i Hermes (plugins.enabled) så att /api/plugins/herman-annotate/ startar.'
  }
}

const INSTRUCTION_TEMPLATES = {
  git: `## Editing workflow (Git / Static / Astro)
- Working copy path: \`/path/to/website-repo\`
- Make edits in the staging branch/directory first, run the build, and verify the rendered page.
- Only publish to live when explicitly requested.`,
  mcp: `## Editing workflow (MCP / CMS)
- Use the configured MCP server for this website to read and update the target content.
- Upload \`[publish]\` images through the CMS media tool and verify the updated URL renders on the page.
- Never publish \`[reference]\` images.`,
  api: `## Editing workflow (REST API / E-commerce)
- Read and update content via the site's configured REST API / CLI tool.
- Double-check product/page IDs and verify the live/staging storefront response after saving.`
}

function isDesktopAppRuntime() {
  if (typeof window === 'undefined' || !window.location) return false
  return window.location.protocol === 'file:'
}

export function resolveUiLanguage(configuredLang) {
  const pref = String(configuredLang || 'auto').trim().toLowerCase()
  if (pref === 'sv' || pref === 'en') return pref
  if (typeof document !== 'undefined') {
    const docLang = String(document.documentElement?.lang || '').toLowerCase()
    if (docLang.startsWith('sv')) return 'sv'
  }
  if (typeof navigator !== 'undefined') {
    const navLang = String(navigator.language || '').toLowerCase()
    if (navLang.startsWith('sv')) return 'sv'
  }
  return 'en'
}

export function formatRelativeTime(isoString, lang = 'en') {
  if (!isoString) return COPY[lang]?.never || 'Never'
  const ms = Date.parse(isoString)
  if (Number.isNaN(ms)) return isoString
  const diffSec = Math.round((Date.now() - ms) / 1000)
  const abs = Math.abs(diffSec)
  const future = diffSec < 0
  if (abs < 60) {
    if (lang === 'sv') return future ? 'om <1 min' : 'nyss'
    return future ? 'in <1 min' : 'just now'
  }
  const mins = Math.round(abs / 60)
  if (mins < 60) {
    if (lang === 'sv') return future ? `om ${mins} min` : `för ${mins} min sedan`
    return future ? `in ${mins}m` : `${mins}m ago`
  }
  const hrs = Math.round(mins / 60)
  if (hrs < 48) {
    if (lang === 'sv') return future ? `om ${hrs} tim` : `för ${hrs} tim sedan`
    return future ? `in ${hrs}h` : `${hrs}h ago`
  }
  const days = Math.round(hrs / 24)
  if (lang === 'sv') return future ? `om ${days} d` : `för ${days} d sedan`
  return future ? `in ${days}d` : `${days}d ago`
}

function triggerFileDownload(filename, content) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return false
  try {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

async function copyTextSafe(ctx, text) {
  try {
    if (ctx?.os?.writeClipboard) {
      await ctx.os.writeClipboard(text)
      return true
    }
    if (ctx?.os?.copyText) {
      await ctx.os.copyText(text)
      return true
    }
  } catch {}
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {}
  return false
}

function extractErrorMessage(err, fallback = 'Request failed') {
  if (!err) return fallback
  const detail = err?.body?.detail || err?.detail || err?.data?.detail
  if (typeof detail === 'string') return detail
  if (detail && typeof detail.message === 'string') return detail.message
  if (typeof err.message === 'string' && err.message.trim()) return err.message
  return fallback
}

function envBadgeVariant(kind) {
  if (kind === 'staging') return 'warn'
  if (kind === 'live') return 'success'
  return 'outline'
}

function jobStatusBadge(status, t) {
  if (status === 'done') return { label: t.statusDone, variant: 'success' }
  if (status === 'error') return { label: t.statusError, variant: 'destructive' }
  if (status === 'working') return { label: t.statusWorking, variant: 'warn' }
  return { label: t.statusAccepted, variant: 'outline' }
}

function inviteStatusBadge(status, t) {
  if (status === 'pending') return { label: t.pending, variant: 'warn' }
  if (status === 'redeemed') return { label: t.redeemed, variant: 'success' }
  if (status === 'revoked') return { label: t.revoked, variant: 'destructive' }
  return { label: t.expired, variant: 'muted' }
}

// ── Website Create / Edit Form ───────────────────────────────────────────────

function SiteEditorCard({ initialSite, availableSkills, t, onCancel, onSave, saving, error }) {
  const [name, setName] = useState(initialSite?.name || '')
  const [description, setDescription] = useState(initialSite?.description || '')
  const [instructionsMd, setInstructionsMd] = useState(initialSite?.instructionsMd || '')
  const [linkedSkills, setLinkedSkills] = useState(initialSite?.linkedSkills || [])
  const [customSkill, setCustomSkill] = useState('')
  const [envs, setEnvs] = useState(() => {
    if (initialSite?.environments?.length) {
      return initialSite.environments.map(e => ({ ...e }))
    }
    return [
      { id: '', label: t.envStaging, kind: 'staging', origin: '', editPolicy: 'allow' },
      { id: '', label: t.envLive, kind: 'live', origin: '', editPolicy: 'confirm' }
    ]
  })
  const [localError, setLocalError] = useState('')

  const updateEnv = (idx, field, value) => {
    setEnvs(prev => prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row)))
  }

  const addEnvRow = () => {
    setEnvs(prev => [...prev, { id: '', label: '', kind: 'custom', origin: '', editPolicy: 'allow' }])
  }

  const removeEnvRow = idx => {
    setEnvs(prev => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)))
  }

  const toggleSkill = skillName => {
    setLinkedSkills(prev =>
      prev.includes(skillName) ? prev.filter(s => s !== skillName) : [...prev, skillName]
    )
  }

  const handleAddCustomSkill = e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const clean = customSkill.trim()
      if (clean && !linkedSkills.includes(clean)) {
        setLinkedSkills(prev => [...prev, clean])
      }
      setCustomSkill('')
    }
  }

  const handleSubmit = () => {
    setLocalError('')
    const cleanName = name.trim()
    if (!cleanName) {
      setLocalError(`${t.siteName} is required.`)
      return
    }
    const validEnvs = envs
      .map(e => ({
        id: e.id || undefined,
        label: (e.label || '').trim(),
        kind: e.kind || 'custom',
        origin: (e.origin || '').trim(),
        editPolicy: e.editPolicy || 'allow'
      }))
      .filter(e => e.origin)

    if (validEnvs.length === 0) {
      setLocalError('At least one environment URL is required.')
      return
    }
    onSave({
      id: initialSite?.id || null,
      name: cleanName,
      description: description.trim(),
      instructionsMd,
      linkedSkills,
      environments: validEnvs
    })
  }

  return jsxs('div', {
    className: 'flex flex-col gap-4 rounded-lg border border-(--ui-stroke-primary)/80 bg-(--ui-bg-secondary)/30 p-4',
    children: [
      jsxs('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          jsx('div', {
            className: 'text-sm font-semibold text-foreground',
            children: initialSite ? t.siteFormEdit : t.siteFormAdd
          }),
          jsx(Button, { variant: 'ghost', size: 'sm', onClick: onCancel, children: t.cancel })
        ]
      }),

      jsxs('div', {
        className: 'grid grid-cols-1 gap-3 sm:grid-cols-2',
        children: [
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.siteName }),
              jsx(Input, {
                value: name,
                placeholder: t.siteNamePh,
                onChange: e => setName(e.target.value)
              })
            ]
          }),
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.siteDesc }),
              jsx(Input, {
                value: description,
                placeholder: t.siteDescPh,
                onChange: e => setDescription(e.target.value)
              })
            ]
          })
        ]
      }),

      // Environments list
      jsxs('div', {
        className: 'flex flex-col gap-2',
        children: [
          jsxs('div', {
            className: 'flex items-center justify-between gap-2',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.environments }),
              jsxs(Button, {
                variant: 'outline',
                size: 'sm',
                onClick: addEnvRow,
                children: [jsx(icons.Plus, { className: 'size-3.5' }), jsx('span', { children: t.addEnv })]
              })
            ]
          }),
          envs.map((env, idx) =>
            jsxs(
              'div',
              {
                className:
                  'grid grid-cols-1 gap-2 rounded-md border border-(--ui-stroke-secondary)/60 bg-(--ui-bg-primary)/50 p-2.5 sm:grid-cols-12',
                children: [
                  jsx('div', {
                    className: 'sm:col-span-2',
                    children: jsxs(Select, {
                      value: env.kind,
                      onValueChange: v => {
                        updateEnv(idx, 'kind', v)
                        if (!env.label || env.label === t.envStaging || env.label === t.envLive) {
                          updateEnv(idx, 'label', v === 'staging' ? t.envStaging : v === 'live' ? t.envLive : '')
                        }
                      },
                      children: [
                        jsx(SelectTrigger, { size: 'sm', children: jsx(SelectValue, {}) }),
                        jsxs(SelectContent, {
                          children: [
                            jsx(SelectItem, { value: 'staging', children: t.envStaging }),
                            jsx(SelectItem, { value: 'live', children: t.envLive }),
                            jsx(SelectItem, { value: 'custom', children: t.envCustom })
                          ]
                        })
                      ]
                    })
                  }),
                  jsx('div', {
                    className: 'sm:col-span-2',
                    children: jsx(Input, {
                      value: env.label,
                      placeholder: t.envLabelPh,
                      onChange: e => updateEnv(idx, 'label', e.target.value)
                    })
                  }),
                  jsx('div', {
                    className: 'sm:col-span-4',
                    children: jsx(Input, {
                      value: env.origin,
                      placeholder: t.envUrlPh,
                      onChange: e => updateEnv(idx, 'origin', e.target.value)
                    })
                  }),
                  jsx('div', {
                    className: 'sm:col-span-3',
                    children: jsxs(Select, {
                      value: env.editPolicy,
                      onValueChange: v => updateEnv(idx, 'editPolicy', v),
                      children: [
                        jsx(SelectTrigger, { size: 'sm', children: jsx(SelectValue, {}) }),
                        jsxs(SelectContent, {
                          children: [
                            jsx(SelectItem, { value: 'allow', children: t.policyAllow }),
                            jsx(SelectItem, { value: 'confirm', children: t.policyConfirm }),
                            jsx(SelectItem, { value: 'readonly', children: t.policyReadonly })
                          ]
                        })
                      ]
                    })
                  }),
                  jsx('div', {
                    className: 'flex items-center justify-end sm:col-span-1',
                    children: jsx(Button, {
                      variant: 'ghost',
                      size: 'icon-xs',
                      disabled: envs.length <= 1,
                      onClick: () => removeEnvRow(idx),
                      children: jsx(icons.Trash2, { className: 'size-3.5 text-(--ui-text-tertiary)' })
                    })
                  })
                ]
              },
              idx
            )
          )
        ]
      }),

      // Platform-agnostic Site Instructions
      jsxs('div', {
        className: 'flex flex-col gap-1.5',
        children: [
          jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.instructionsLabel }),
          jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.instructionsHint }),
          jsxs('div', {
            className: 'flex flex-wrap items-center gap-1.5 py-0.5',
            children: [
              jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.insertTemplate }),
              jsx(Button, {
                variant: 'outline',
                size: 'sm',
                onClick: () => setInstructionsMd(prev => (prev ? `${prev}\n\n${INSTRUCTION_TEMPLATES.git}` : INSTRUCTION_TEMPLATES.git)),
                children: t.tplGit
              }),
              jsx(Button, {
                variant: 'outline',
                size: 'sm',
                onClick: () => setInstructionsMd(prev => (prev ? `${prev}\n\n${INSTRUCTION_TEMPLATES.mcp}` : INSTRUCTION_TEMPLATES.mcp)),
                children: t.tplMcp
              }),
              jsx(Button, {
                variant: 'outline',
                size: 'sm',
                onClick: () => setInstructionsMd(prev => (prev ? `${prev}\n\n${INSTRUCTION_TEMPLATES.api}` : INSTRUCTION_TEMPLATES.api)),
                children: t.tplApi
              })
            ]
          }),
          jsx(Textarea, {
            className: 'min-h-[140px] font-mono text-xs',
            value: instructionsMd,
            placeholder: INSTRUCTION_TEMPLATES.git,
            onChange: e => setInstructionsMd(e.target.value)
          })
        ]
      }),

      // Linked Hermes Skills
      jsxs('div', {
        className: 'flex flex-col gap-1.5',
        children: [
          jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.skillsLabel }),
          jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.skillsHint }),
          jsxs('div', {
            className: 'flex flex-wrap gap-1.5',
            children: [
              jsx(Badge, { variant: 'outline', children: 'herman-annotate:visual-edit (auto)' }),
              linkedSkills.map(s =>
                jsx(
                  Button,
                  {
                    variant: 'secondary',
                    size: 'sm',
                    onClick: () => toggleSkill(s),
                    children: `${s} ×`
                  },
                  `sel-${s}`
                )
              )
            ]
          }),
          availableSkills.length > 0
            ? jsxs('div', {
                className: 'flex flex-wrap gap-1.5 pt-1',
                children: availableSkills
                  .filter(s => !linkedSkills.includes(s.name))
                  .slice(0, 14)
                  .map(s =>
                    jsx(
                      Button,
                      {
                        variant: 'ghost',
                        size: 'sm',
                        title: s.description || s.name,
                        onClick: () => toggleSkill(s.name),
                        children: `+ ${s.name}`
                      },
                      `avail-${s.name}`
                    )
                  )
              })
            : null,
          jsx(Input, {
            className: 'max-w-xs',
            value: customSkill,
            placeholder: t.customSkillPh,
            onChange: e => setCustomSkill(e.target.value),
            onKeyDown: handleAddCustomSkill
          })
        ]
      }),

      localError || error
        ? jsx('div', { className: 'text-xs text-destructive', children: localError || error })
        : null,

      jsxs('div', {
        className: 'flex items-center gap-2 pt-1',
        children: [
          jsx(Button, {
            variant: 'default',
            size: 'sm',
            disabled: saving,
            onClick: handleSubmit,
            children: t.saveSite
          }),
          jsx(Button, { variant: 'ghost', size: 'sm', onClick: onCancel, children: t.cancel })
        ]
      })
    ]
  })
}

// ── Export .herman Sync File Panel ───────────────────────────────────────────

function ExportHermanCard({ ctx, site, defaultTtlHours, t, lang, onClose, onExported }) {
  const [selectedEnvIds, setSelectedEnvIds] = useState(() => (site.environments || []).map(e => e.id))
  const [ttlPreset, setTtlPreset] = useState(() => {
    if (defaultTtlHours === 2) return '2h'
    if (defaultTtlHours === 48) return '48h'
    if (defaultTtlHours === 168) return '7d'
    return '24h'
  })
  const [encrypt, setEncrypt] = useState(true)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState(null)
  const [copied, setCopied] = useState(false)

  const toggleEnv = envId => {
    setSelectedEnvIds(prev => {
      if (prev.includes(envId)) {
        return prev.length <= 1 ? prev : prev.filter(id => id !== envId)
      }
      return [...prev, envId]
    })
  }

  const handleGenerate = async () => {
    setError('')
    setBusy(true)
    try {
      const res = await ctx.rest(`/sites/${encodeURIComponent(site.id)}/invites`, {
        method: 'POST',
        body: {
          ttlPreset,
          envIds: selectedEnvIds,
          encrypt,
          label: label.trim()
        }
      })
      setReceipt(res)
      if (res?.filename && res?.fileContent) {
        triggerFileDownload(res.filename, res.fileContent)
      }
      onExported?.()
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to export .herman file.'))
    } finally {
      setBusy(false)
    }
  }

  const handleCopyCode = async () => {
    if (!receipt?.passcode) return
    const ok = await copyTextSafe(ctx, receipt.passcode)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const ttlOptions = [
    { value: '2h', label: t.ttl2h },
    { value: '24h', label: t.ttl24h },
    { value: '48h', label: t.ttl48h },
    { value: '7d', label: t.ttl7d }
  ]

  return jsxs('div', {
    className: 'flex flex-col gap-3 rounded-lg border border-(--ui-stroke-primary)/80 bg-(--ui-bg-secondary)/35 p-4',
    children: [
      jsxs('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          jsxs('div', {
            className: 'flex items-center gap-2',
            children: [
              jsx(Codicon, { name: 'key', className: 'size-4 text-(--ui-text-secondary)' }),
              jsx('div', {
                className: 'text-sm font-semibold text-foreground',
                children: `${t.exportTitle} — ${site.name}`
              })
            ]
          }),
          jsx(Button, { variant: 'ghost', size: 'sm', onClick: onClose, children: t.close })
        ]
      }),

      !receipt
        ? jsxs('div', {
            className: 'flex flex-col gap-3',
            children: [
              jsx('p', { className: 'text-xs text-(--ui-text-secondary)', children: t.exportDesc }),

              // Environments selection
              jsxs('div', {
                className: 'flex flex-col gap-1.5',
                children: [
                  jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.selectEnvs }),
                  jsxs('div', {
                    className: 'flex flex-wrap gap-2',
                    children: (site.environments || []).map(env => {
                      const checked = selectedEnvIds.includes(env.id)
                      return jsxs(
                        'label',
                        {
                          className:
                            'flex cursor-pointer items-center gap-2 rounded-md border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-primary)/50 px-2.5 py-1.5 text-xs',
                          children: [
                            jsx('input', {
                              type: 'checkbox',
                              checked,
                              onChange: () => toggleEnv(env.id)
                            }),
                            jsx(Badge, { variant: envBadgeVariant(env.kind), children: env.label }),
                            jsx('span', { className: 'font-mono text-[0.6875rem] text-(--ui-text-tertiary)', children: env.origin })
                          ]
                        },
                        env.id
                      )
                    })
                  })
                ]
              }),

              // TTL preset selection
              jsxs('div', {
                className: 'flex flex-col gap-1.5',
                children: [
                  jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.selectTtl }),
                  jsx(SegmentedControl, {
                    value: ttlPreset,
                    onValueChange: v => setTtlPreset(v),
                    options: ttlOptions
                  })
                ]
              }),

              // Device / recipient label
              jsxs('div', {
                className: 'flex flex-col gap-1',
                children: [
                  jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.deviceLabel }),
                  jsx(Input, {
                    className: 'max-w-sm',
                    value: label,
                    placeholder: t.deviceLabelPh,
                    onChange: e => setLabel(e.target.value)
                  })
                ]
              }),

              // AES-256-GCM encryption checkbox
              jsxs('label', {
                className:
                  'flex cursor-pointer items-start gap-2.5 rounded-md border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-primary)/40 p-3 text-xs',
                children: [
                  jsx('input', {
                    type: 'checkbox',
                    className: 'mt-0.5',
                    checked: encrypt,
                    onChange: e => setEncrypt(e.target.checked)
                  }),
                  jsxs('div', {
                    className: 'flex flex-col gap-0.5',
                    children: [
                      jsx('span', { className: 'font-medium text-foreground', children: t.encryptLabel }),
                      jsx('span', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.encryptHint })
                    ]
                  })
                ]
              }),

              error ? jsx('div', { className: 'text-xs text-destructive', children: error }) : null,

              jsxs('div', {
                className: 'flex items-center gap-2',
                children: [
                  jsxs(Button, {
                    variant: 'default',
                    size: 'sm',
                    disabled: busy,
                    onClick: () => void handleGenerate(),
                    children: [
                      jsx(Codicon, { name: 'cloud-download', className: 'size-3.5' }),
                      jsx('span', { children: busy ? t.generating : t.generateAndDownload })
                    ]
                  }),
                  jsx(Button, { variant: 'ghost', size: 'sm', onClick: onClose, children: t.cancel })
                ]
              })
            ]
          })
        : jsxs('div', {
            className: 'flex flex-col gap-3 rounded-md border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-primary)/60 p-3.5',
            children: [
              jsxs('div', {
                className: 'flex flex-wrap items-center justify-between gap-2',
                children: [
                  jsxs('div', {
                    className: 'flex items-center gap-2',
                    children: [
                      jsx(Badge, { variant: 'success', children: t.exportReadyTitle }),
                      jsx('span', { className: 'font-mono text-xs text-foreground', children: receipt.filename })
                    ]
                  }),
                  jsx('span', {
                    className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
                    children: `${t.expiresAt}: ${formatRelativeTime(receipt.expiresAt, lang)} (${receipt.expiresAt})`
                  })
                ]
              }),

              receipt.encrypted && receipt.passcode
                ? jsxs('div', {
                    className: 'flex flex-col gap-1.5 rounded-md border border-(--ui-stroke-primary)/80 bg-(--ui-bg-secondary)/50 p-3',
                    children: [
                      jsx('div', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.passcodeLabel }),
                      jsxs('div', {
                        className: 'flex flex-wrap items-center gap-2',
                        children: [
                          jsx('code', {
                            className: 'rounded bg-(--ui-bg-primary) px-3 py-1.5 font-mono text-base font-bold tracking-widest text-foreground',
                            children: receipt.passcode
                          }),
                          jsxs(Button, {
                            variant: 'secondary',
                            size: 'sm',
                            onClick: () => void handleCopyCode(),
                            children: [
                              jsx(icons.Clipboard, { className: 'size-3.5' }),
                              jsx('span', { children: copied ? t.copied : t.copyCode })
                            ]
                          })
                        ]
                      }),
                      jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.encryptHint })
                    ]
                  })
                : null,

              jsxs('div', {
                className: 'flex items-center gap-2',
                children: [
                  jsxs(Button, {
                    variant: 'outline',
                    size: 'sm',
                    onClick: () => triggerFileDownload(receipt.filename, receipt.fileContent),
                    children: [
                      jsx(Codicon, { name: 'cloud-download', className: 'size-3.5' }),
                      jsx('span', { children: t.downloadAgain })
                    ]
                  }),
                  jsx(Button, { variant: 'ghost', size: 'sm', onClick: onClose, children: t.close })
                ]
              })
            ]
          })
    ]
  })
}

// ── Settings Panel (shared between Tab 4 and Settings -> Plugins) ────────────

function AnnotateSettingsPanel({ ctx, statusData, t, onSaved }) {
  const s = statusData?.settings || {}
  const [publicUrl, setPublicUrl] = useState(s.publicUrl || '')
  const [bindHost, setBindHost] = useState(s.bindHost || '127.0.0.1')
  const [bindPort, setBindPort] = useState(String(s.bindPort || 8787))
  const [defaultTtl, setDefaultTtl] = useState(String(s.defaultInviteTtlHours || 24))
  const [maxMb, setMaxMb] = useState(String(s.maxAttachmentMb || 25))
  const [trustProxy, setTrustProxy] = useState(Boolean(s.trustProxy))
  const [language, setLanguage] = useState(s.language || 'auto')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    if (!statusData?.settings) return
    const next = statusData.settings
    setPublicUrl(next.publicUrl || '')
    setBindHost(next.bindHost || '127.0.0.1')
    setBindPort(String(next.bindPort || 8787))
    setDefaultTtl(String(next.defaultInviteTtlHours || 24))
    setMaxMb(String(next.maxAttachmentMb || 25))
    setTrustProxy(Boolean(next.trustProxy))
    setLanguage(next.language || 'auto')
  }, [statusData?.settings?.publicUrl, statusData?.settings?.bindHost, statusData?.settings?.bindPort, statusData?.settings?.language])

  const handleSave = async () => {
    setError('')
    setSavedMsg('')
    setBusy(true)
    try {
      await ctx.rest('/settings', {
        method: 'PUT',
        body: {
          publicUrl: publicUrl.trim(),
          bindHost: bindHost.trim(),
          bindPort: Number(bindPort) || 8787,
          defaultInviteTtlHours: Number(defaultTtl) || 24,
          maxAttachmentMb: Number(maxMb) || 25,
          trustProxy,
          language
        }
      })
      setSavedMsg(t.settingsSaved)
      onSaved?.()
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not save settings.'))
    } finally {
      setBusy(false)
    }
  }

  return jsxs('div', {
    className: 'flex flex-col gap-4 rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/25 p-4',
    children: [
      jsx('div', { className: 'text-sm font-semibold text-foreground', children: t.settingsTitle }),
      jsxs('div', {
        className: 'flex flex-col gap-1',
        children: [
          jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.publicUrlLabel }),
          jsx(Input, {
            value: publicUrl,
            placeholder: 'https://annotate.example.com',
            onChange: e => setPublicUrl(e.target.value)
          }),
          jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.publicUrlHint })
        ]
      }),
      jsxs('div', {
        className: 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4',
        children: [
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.bindHostLabel }),
              jsx(Input, { value: bindHost, onChange: e => setBindHost(e.target.value) })
            ]
          }),
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.bindPortLabel }),
              jsx(Input, { value: bindPort, onChange: e => setBindPort(e.target.value) })
            ]
          }),
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.defaultTtlLabel }),
              jsxs(Select, {
                value: defaultTtl,
                onValueChange: v => setDefaultTtl(v),
                children: [
                  jsx(SelectTrigger, { size: 'sm', children: jsx(SelectValue, {}) }),
                  jsxs(SelectContent, {
                    children: [
                      jsx(SelectItem, { value: '2', children: t.ttl2h }),
                      jsx(SelectItem, { value: '24', children: t.ttl24h }),
                      jsx(SelectItem, { value: '48', children: t.ttl48h }),
                      jsx(SelectItem, { value: '168', children: t.ttl7d })
                    ]
                  })
                ]
              })
            ]
          }),
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.maxAttachmentLabel }),
              jsx(Input, { value: maxMb, onChange: e => setMaxMb(e.target.value) })
            ]
          })
        ]
      }),

      jsxs('div', {
        className: 'grid grid-cols-1 gap-3 sm:grid-cols-2',
        children: [
          jsxs('div', {
            className: 'flex flex-col gap-1',
            children: [
              jsx('label', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: t.languageLabel }),
              jsxs(Select, {
                value: language,
                onValueChange: v => setLanguage(v),
                children: [
                  jsx(SelectTrigger, { size: 'sm', children: jsx(SelectValue, {}) }),
                  jsxs(SelectContent, {
                    children: [
                      jsx(SelectItem, { value: 'auto', children: t.langAuto }),
                      jsx(SelectItem, { value: 'en', children: t.langEn }),
                      jsx(SelectItem, { value: 'sv', children: t.langSv })
                    ]
                  })
                ]
              })
            ]
          }),
          jsxs('label', {
            className: 'flex cursor-pointer items-center gap-2 self-end pb-2 text-xs text-(--ui-text-secondary)',
            children: [
              jsx('input', {
                type: 'checkbox',
                checked: trustProxy,
                onChange: e => setTrustProxy(e.target.checked)
              }),
              jsx('span', { children: t.trustProxyLabel })
            ]
          })
        ]
      }),

      jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.restartHint }),
      error ? jsx('div', { className: 'text-xs text-destructive', children: error }) : null,
      savedMsg ? jsx('div', { className: 'text-xs text-foreground', children: savedMsg }) : null,

      jsx('div', {
        className: 'flex items-center gap-2',
        children: jsx(Button, {
          variant: 'default',
          size: 'sm',
          disabled: busy,
          onClick: () => void handleSave(),
          children: t.saveSettings
        })
      })
    ]
  })
}

// ── Main Herman Annotate Page ────────────────────────────────────────────────

function HermanAnnotatePage({ ctx }) {
  const activationEpoch = useGatewayActivationEpoch()
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState('sites')
  const [editingSite, setEditingSite] = useState(null) // null | 'new' | siteObj
  const [exportingSite, setExportingSite] = useState(null)
  const [savingSite, setSavingSite] = useState(false)
  const [siteError, setSiteError] = useState('')
  const [confirmDeleteSite, setConfirmDeleteSite] = useState(null)
  const [confirmRevokeDevice, setConfirmRevokeDevice] = useState(null)

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: [PLUGIN_ID] })
  }

  useEffect(() => {
    const off1 = ctx.onEvent?.('plugin.herman-annotate.job.updated', invalidateAll)
    const off2 = ctx.onEvent?.('plugin.herman-annotate.job.admitted', invalidateAll)
    const off3 = ctx.onEvent?.('plugin.herman-annotate.state.changed', invalidateAll)
    return () => {
      off1?.()
      off2?.()
      off3?.()
    }
  }, [ctx])

  const statusQuery = useQuery({
    queryKey: [PLUGIN_ID, 'status', activationEpoch],
    queryFn: () => ctx.rest('/status'),
    staleTime: 10_000,
    refetchInterval: 15_000,
    retry: 1
  })

  const sitesQuery = useQuery({
    queryKey: [PLUGIN_ID, 'sites', activationEpoch],
    queryFn: () => ctx.rest('/sites'),
    staleTime: 5_000,
    enabled: !statusQuery.isError
  })

  const devicesQuery = useQuery({
    queryKey: [PLUGIN_ID, 'devices', activationEpoch],
    queryFn: () => ctx.rest('/devices'),
    staleTime: 5_000,
    enabled: !statusQuery.isError && activeTab === 'sync'
  })

  const invitesQuery = useQuery({
    queryKey: [PLUGIN_ID, 'invites', activationEpoch],
    queryFn: () => ctx.rest('/invites'),
    staleTime: 5_000,
    enabled: !statusQuery.isError && activeTab === 'sync'
  })

  const jobsQuery = useQuery({
    queryKey: [PLUGIN_ID, 'jobs', activationEpoch],
    queryFn: () => ctx.rest('/jobs?limit=30'),
    staleTime: 5_000,
    refetchInterval: activeTab === 'jobs' ? 5_000 : false,
    enabled: !statusQuery.isError && activeTab === 'jobs'
  })

  const lang = resolveUiLanguage(statusQuery.data?.settings?.language)
  const t = COPY[lang] || COPY.en
  const sites = sitesQuery.data?.sites || []
  const devices = devicesQuery.data?.devices || []
  const invites = invitesQuery.data?.invites || []
  const jobs = jobsQuery.data?.jobs || []
  const availableSkills = statusQuery.data?.availableSkills || []
  const sitesById = useMemo(() => {
    const map = {}
    for (const s of sites) map[s.id] = s
    return map
  }, [sites])

  const handleSaveSite = async payload => {
    setSiteError('')
    setSavingSite(true)
    try {
      if (payload.id) {
        await ctx.rest(`/sites/${encodeURIComponent(payload.id)}`, { method: 'PUT', body: payload })
      } else {
        await ctx.rest('/sites', { method: 'POST', body: payload })
      }
      setEditingSite(null)
      invalidateAll()
    } catch (err) {
      setSiteError(extractErrorMessage(err, 'Failed to save website.'))
    } finally {
      setSavingSite(false)
    }
  }

  const handleDeleteSite = async site => {
    try {
      await ctx.rest(`/sites/${encodeURIComponent(site.id)}`, { method: 'DELETE' })
      if (exportingSite?.id === site.id) setExportingSite(null)
      if (editingSite?.id === site.id) setEditingSite(null)
      invalidateAll()
    } catch (err) {
      host.notify?.({ kind: 'error', message: extractErrorMessage(err, 'Could not delete website.') })
    }
  }

  const handleRevokeInvite = async inviteId => {
    try {
      await ctx.rest(`/invites/${encodeURIComponent(inviteId)}`, { method: 'DELETE' })
      invalidateAll()
    } catch (err) {
      host.notify?.({ kind: 'error', message: extractErrorMessage(err, 'Could not revoke invite.') })
    }
  }

  const handleRevokeDevice = async device => {
    try {
      await ctx.rest(`/devices/${encodeURIComponent(device.id)}`, { method: 'DELETE' })
      invalidateAll()
    } catch (err) {
      host.notify?.({ kind: 'error', message: extractErrorMessage(err, 'Could not revoke device.') })
    }
  }

  const listener = statusQuery.data?.listener
  const counts = statusQuery.data?.counts || { sites: sites.length, activeDevices: 0, recentJobs: 0 }

  return jsxs('div', {
    className: 'flex h-full min-h-0 w-full flex-col overflow-hidden',
    children: [
      jsx('div', {
        className: 'shrink-0 px-5',
        // Reserve 52px top margin in Hermes Desktop for Windows window controls (matches outline/snabbrutiner).
        style: { paddingTop: isDesktopAppRuntime() ? '3.25rem' : '1.25rem' },
        children: jsx(PanelHeader, {
          title: t.title,
          subtitle: t.subtitle,
          actions: jsxs('div', {
            className: 'flex flex-wrap items-center gap-2',
            children: [
              listener
                ? jsx(Badge, {
                    variant: listener.reachable ? 'success' : 'warn',
                    children: listener.reachable ? t.listenerOnline : t.listenerOffline
                  })
                : null,
              jsxs(Button, {
                variant: 'outline',
                size: 'sm',
                onClick: invalidateAll,
                children: [jsx(icons.RefreshCw, { className: 'size-3.5' }), jsx('span', { children: t.refresh })]
              }),
              jsxs(Button, {
                variant: 'default',
                size: 'sm',
                onClick: () => {
                  setActiveTab('sites')
                  setExportingSite(null)
                  setSiteError('')
                  setEditingSite('new')
                },
                children: [jsx(icons.Plus, { className: 'size-3.5' }), jsx('span', { children: t.addSite })]
              })
            ]
          })
        })
      }),

      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-3',
        children: statusQuery.isError
          ? jsx(EmptyState, {
              icon: jsx(icons.AlertCircle, { className: 'size-6 text-(--ui-text-tertiary)' }),
              title: t.backendUnavailableTitle,
              description: t.backendUnavailableDesc
            })
          : jsxs('div', {
              className: 'mx-auto flex w-full max-w-5xl flex-col gap-4',
              children: [
                // KPI + Endpoint bar
                jsxs('div', {
                  className: 'grid grid-cols-1 gap-3 sm:grid-cols-3',
                  children: [
                    jsxs('div', {
                      className: 'rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/25 p-3.5',
                      children: [
                        jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.kpiSites }),
                        jsx('div', { className: 'mt-1 text-xl font-semibold text-foreground', children: counts.sites })
                      ]
                    }),
                    jsxs('div', {
                      className: 'rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/25 p-3.5',
                      children: [
                        jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.kpiDevices }),
                        jsx('div', { className: 'mt-1 text-xl font-semibold text-foreground', children: counts.activeDevices })
                      ]
                    }),
                    jsxs('div', {
                      className: 'rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/25 p-3.5',
                      children: [
                        jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-tertiary)', children: t.endpointLabel }),
                        jsx('div', {
                          className: 'mt-1 truncate font-mono text-xs font-medium text-foreground',
                          title: listener?.effectiveEndpointUrl || '',
                          children: listener?.effectiveEndpointUrl || 'http://127.0.0.1:8787'
                        })
                      ]
                    })
                  ]
                }),

                // Tabs
                jsx(SegmentedControl, {
                  value: activeTab,
                  onValueChange: v => setActiveTab(v),
                  options: [
                    { value: 'sites', label: t.tabSites },
                    { value: 'sync', label: t.tabSync },
                    { value: 'jobs', label: t.tabJobs },
                    { value: 'settings', label: t.tabSettings }
                  ]
                }),

                // TAB 1: Websites
                activeTab === 'sites'
                  ? jsxs('div', {
                      className: 'flex flex-col gap-3',
                      children: [
                        editingSite
                          ? jsx(SiteEditorCard, {
                              initialSite: editingSite === 'new' ? null : editingSite,
                              availableSkills,
                              t,
                              saving: savingSite,
                              error: siteError,
                              onCancel: () => setEditingSite(null),
                              onSave: payload => void handleSaveSite(payload)
                            })
                          : null,

                        exportingSite
                          ? jsx(ExportHermanCard, {
                              ctx,
                              site: exportingSite,
                              defaultTtlHours: statusQuery.data?.settings?.defaultInviteTtlHours || 24,
                              t,
                              lang,
                              onClose: () => setExportingSite(null),
                              onExported: invalidateAll
                            })
                          : null,

                        sitesQuery.isLoading
                          ? jsxs('div', {
                              className: 'flex flex-col gap-2',
                              children: [jsx(Skeleton, { className: 'h-28 w-full' }), jsx(Skeleton, { className: 'h-28 w-full' })]
                            })
                          : sites.length === 0 && !editingSite
                            ? jsx(EmptyState, {
                                icon: jsx(Codicon, { name: 'globe', className: 'size-6 text-(--ui-text-tertiary)' }),
                                title: t.noSitesTitle,
                                description: t.noSitesDesc,
                                action: jsxs(Button, {
                                  variant: 'default',
                                  size: 'sm',
                                  onClick: () => setEditingSite('new'),
                                  children: [jsx(icons.Plus, { className: 'size-3.5' }), jsx('span', { children: t.addSite })]
                                })
                              })
                            : sites.map(site =>
                                jsxs(
                                  'div',
                                  {
                                    className:
                                      'flex flex-col gap-3 rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/20 p-4',
                                    children: [
                                      jsxs('div', {
                                        className: 'flex flex-wrap items-start justify-between gap-2',
                                        children: [
                                          jsxs('div', {
                                            className: 'flex flex-col gap-0.5',
                                            children: [
                                              jsxs('div', {
                                                className: 'flex flex-wrap items-center gap-2',
                                                children: [
                                                  jsx('span', { className: 'text-sm font-semibold text-foreground', children: site.name }),
                                                  jsx(Badge, { variant: 'outline', children: t.devicesCount(site.activeDeviceCount || 0) }),
                                                  site.pendingInviteCount > 0
                                                    ? jsx(Badge, { variant: 'warn', children: t.pendingInvitesCount(site.pendingInviteCount) })
                                                    : null
                                                ]
                                              }),
                                              site.description
                                                ? jsx('div', { className: 'text-xs text-(--ui-text-secondary)', children: site.description })
                                                : null
                                            ]
                                          }),
                                          jsxs('div', {
                                            className: 'flex flex-wrap items-center gap-1.5',
                                            children: [
                                              jsxs(Button, {
                                                variant: 'default',
                                                size: 'sm',
                                                onClick: () => {
                                                  setEditingSite(null)
                                                  setExportingSite(site)
                                                },
                                                children: [
                                                  jsx(Codicon, { name: 'key', className: 'size-3.5' }),
                                                  jsx('span', { children: t.exportHerman })
                                                ]
                                              }),
                                              jsx(Button, {
                                                variant: 'outline',
                                                size: 'sm',
                                                onClick: () => {
                                                  setExportingSite(null)
                                                  setSiteError('')
                                                  setEditingSite(site)
                                                },
                                                children: t.edit
                                              }),
                                              jsx(Button, {
                                                variant: 'ghost',
                                                size: 'icon-xs',
                                                title: t.delete,
                                                onClick: () => setConfirmDeleteSite(site),
                                                children: jsx(icons.Trash2, { className: 'size-3.5 text-(--ui-text-tertiary)' })
                                              })
                                            ]
                                          })
                                        ]
                                      }),

                                      // Environments list
                                      jsxs('div', {
                                        className: 'flex flex-wrap gap-2',
                                        children: (site.environments || []).map(env =>
                                          jsxs(
                                            'div',
                                            {
                                              className:
                                                'flex items-center gap-1.5 rounded-md border border-(--ui-stroke-secondary)/60 bg-(--ui-bg-primary)/50 px-2.5 py-1 text-xs',
                                              children: [
                                                jsx(Badge, { variant: envBadgeVariant(env.kind), children: env.label }),
                                                jsx('button', {
                                                  type: 'button',
                                                  className: 'font-mono text-[0.6875rem] text-(--ui-text-secondary) hover:underline',
                                                  onClick: () => openExternalLink(env.origin),
                                                  children: env.origin
                                                }),
                                                jsx('span', {
                                                  className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
                                                  children:
                                                    env.editPolicy === 'readonly'
                                                      ? `· ${t.policyReadonly}`
                                                      : env.editPolicy === 'confirm'
                                                        ? `· ${t.policyConfirm}`
                                                        : ''
                                                })
                                              ]
                                            },
                                            env.id
                                          )
                                        )
                                      }),

                                      // Instructions & linked skills summary
                                      jsxs('div', {
                                        className: 'flex flex-col gap-1.5 rounded-md bg-(--ui-bg-primary)/40 p-2.5 text-xs',
                                        children: [
                                          jsxs('div', {
                                            className: 'flex flex-wrap items-center gap-1.5',
                                            children: [
                                              jsx('span', { className: 'font-medium text-(--ui-text-secondary)', children: `${t.linkedSkills}:` }),
                                              jsx(Badge, { variant: 'outline', children: 'visual-edit' }),
                                              (site.linkedSkills || []).map(sk =>
                                                jsx(Badge, { variant: 'secondary', children: sk }, sk)
                                              )
                                            ]
                                          }),
                                          jsx('div', {
                                            className: 'line-clamp-2 whitespace-pre-wrap font-mono text-[0.6875rem] text-(--ui-text-tertiary)',
                                            children: site.instructionsMd ? site.instructionsMd : t.noInstructions
                                          })
                                        ]
                                      })
                                    ]
                                  },
                                  site.id
                                )
                              )
                      ]
                    })
                  : null,

                // TAB 2: Sync & Devices
                activeTab === 'sync'
                  ? jsxs('div', {
                      className: 'flex flex-col gap-5',
                      children: [
                        // Paired browsers
                        jsxs('div', {
                          className: 'flex flex-col gap-2',
                          children: [
                            jsx('div', { className: 'text-xs font-semibold uppercase tracking-wide text-(--ui-text-secondary)', children: t.pairedDevices }),
                            devices.length === 0
                              ? jsx('div', {
                                  className: 'rounded-lg border border-(--ui-stroke-secondary)/60 p-4 text-xs text-(--ui-text-secondary)',
                                  children: t.noDevices
                                })
                              : devices.map(dev =>
                                  jsxs(
                                    'div',
                                    {
                                      className:
                                        'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/20 px-3.5 py-2.5 text-xs',
                                      children: [
                                        jsxs('div', {
                                          className: 'flex flex-col gap-0.5',
                                          children: [
                                            jsxs('div', {
                                              className: 'flex items-center gap-2',
                                              children: [
                                                jsx('span', { className: 'font-medium text-foreground', children: dev.name }),
                                                jsx(Badge, {
                                                  variant: dev.status === 'active' ? 'success' : 'muted',
                                                  children: dev.status === 'active' ? t.active : dev.status === 'revoked' ? t.revoked : t.expired
                                                }),
                                                jsx('span', {
                                                  className: 'text-(--ui-text-secondary)',
                                                  children: sitesById[dev.siteId]?.name || dev.siteId
                                                })
                                              ]
                                            }),
                                            jsxs('div', {
                                              className: 'flex flex-wrap items-center gap-2 text-[0.6875rem] text-(--ui-text-tertiary)',
                                              children: [
                                                jsx('span', { className: 'font-mono', children: (dev.allowedOrigins || []).join(', ') }),
                                                jsx('span', { children: `· ${t.lastSeen}: ${formatRelativeTime(dev.lastSeenAt, lang)}` })
                                              ]
                                            })
                                          ]
                                        }),
                                        dev.status === 'active'
                                          ? jsx(Button, {
                                              variant: 'outline',
                                              size: 'sm',
                                              onClick: () => setConfirmRevokeDevice(dev),
                                              children: t.revoke
                                            })
                                          : null
                                      ]
                                    },
                                    dev.id
                                  )
                                )
                          ]
                        }),

                        jsx(Separator, {}),

                        // Pending & recent invites
                        jsxs('div', {
                          className: 'flex flex-col gap-2',
                          children: [
                            jsx('div', { className: 'text-xs font-semibold uppercase tracking-wide text-(--ui-text-secondary)', children: t.pendingInvites }),
                            invites.length === 0
                              ? jsx('div', {
                                  className: 'rounded-lg border border-(--ui-stroke-secondary)/60 p-4 text-xs text-(--ui-text-secondary)',
                                  children: t.noInvites
                                })
                              : invites.map(inv => {
                                  const stBadge = inviteStatusBadge(inv.status, t)
                                  return jsxs(
                                    'div',
                                    {
                                      className:
                                        'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/15 px-3.5 py-2.5 text-xs',
                                      children: [
                                        jsxs('div', {
                                          className: 'flex flex-col gap-0.5',
                                          children: [
                                            jsxs('div', {
                                              className: 'flex flex-wrap items-center gap-2',
                                              children: [
                                                jsx('span', {
                                                  className: 'font-medium text-foreground',
                                                  children: sitesById[inv.siteId]?.name || inv.siteId
                                                }),
                                                jsx(Badge, { variant: stBadge.variant, children: stBadge.label }),
                                                jsx(Badge, {
                                                  variant: inv.encrypted ? 'outline' : 'muted',
                                                  children: inv.encrypted ? t.encryptedBadge : t.plainBadge
                                                }),
                                                inv.label ? jsx('span', { className: 'text-(--ui-text-secondary)', children: inv.label }) : null
                                              ]
                                            }),
                                            jsx('div', {
                                              className: 'text-[0.6875rem] text-(--ui-text-tertiary)',
                                              children: `${t.expiresAt}: ${formatRelativeTime(inv.expiresAt, lang)} · ${inv.id}`
                                            })
                                          ]
                                        }),
                                        inv.status === 'pending'
                                          ? jsx(Button, {
                                              variant: 'outline',
                                              size: 'sm',
                                              onClick: () => void handleRevokeInvite(inv.id),
                                              children: t.revoke
                                            })
                                          : null
                                      ]
                                    },
                                    inv.id
                                  )
                                })
                          ]
                        })
                      ]
                    })
                  : null,

                // TAB 3: Activity / Jobs
                activeTab === 'jobs'
                  ? jsxs('div', {
                      className: 'flex flex-col gap-2.5',
                      children:
                        jobs.length === 0
                          ? jsx(EmptyState, {
                              icon: jsx(icons.Clock, { className: 'size-6 text-(--ui-text-tertiary)' }),
                              title: t.noJobsTitle,
                              description: t.noJobsDesc
                            })
                          : jobs.map(job => {
                              const badge = jobStatusBadge(job.status, t)
                              const items = job.result?.annotationResults || Object.values(job.itemResults || {})
                              return jsxs(
                                'div',
                                {
                                  className:
                                    'flex flex-col gap-2 rounded-lg border border-(--ui-stroke-secondary)/70 bg-(--ui-bg-secondary)/20 p-3.5 text-xs',
                                  children: [
                                    jsxs('div', {
                                      className: 'flex flex-wrap items-center justify-between gap-2',
                                      children: [
                                        jsxs('div', {
                                          className: 'flex flex-wrap items-center gap-2',
                                          children: [
                                            jsx(Badge, { variant: badge.variant, children: badge.label }),
                                            jsx('span', {
                                              className: 'font-semibold text-foreground',
                                              children: sitesById[job.siteId]?.name || job.siteId
                                            }),
                                            job.envLabel
                                              ? jsx(Badge, { variant: envBadgeVariant(job.envKind), children: job.envLabel })
                                              : null,
                                            jsx('span', {
                                              className: 'text-(--ui-text-tertiary)',
                                              children: `${job.annotationCount} pt · ${formatRelativeTime(job.createdAt, lang)}`
                                            })
                                          ]
                                        }),
                                        job.pageUrl
                                          ? jsxs(Button, {
                                              variant: 'ghost',
                                              size: 'sm',
                                              onClick: () => openExternalLink(job.pageUrl),
                                              children: [
                                                jsx(icons.ExternalLink, { className: 'size-3.5' }),
                                                jsx('span', { children: t.openPage })
                                              ]
                                            })
                                          : null
                                      ]
                                    }),
                                    job.summary
                                      ? jsx('div', { className: 'text-(--ui-text-secondary)', children: job.summary })
                                      : null,
                                    items.length > 0
                                      ? jsxs('div', {
                                          className: 'flex flex-col gap-1 border-t border-(--ui-stroke-secondary)/40 pt-2',
                                          children: items.map(it =>
                                            jsxs(
                                              'div',
                                              {
                                                className: 'flex items-start gap-2 text-[0.6875rem]',
                                                children: [
                                                  jsx('span', {
                                                    className: it.status === 'done' ? 'font-bold text-foreground' : 'font-bold text-destructive',
                                                    children: it.status === 'done' ? (it.verification?.status === 'passed' ? '✓' : '?') : '✗'
                                                  }),
                                                  jsx('span', {
                                                    className: 'text-(--ui-text-secondary)',
                                                    children: it.summary || it.error?.message || it.annotationId
                                                  })
                                                ]
                                              },
                                              it.annotationId
                                            )
                                          )
                                        })
                                      : null
                                  ]
                                },
                                job.jobId
                              )
                            })
                    })
                  : null,

                // TAB 4: Settings
                activeTab === 'settings'
                  ? jsx(AnnotateSettingsPanel, {
                      ctx,
                      statusData: statusQuery.data,
                      t,
                      onSaved: invalidateAll
                    })
                  : null
              ]
            })
      }),

      // Confirm site deletion
      jsx(ConfirmDialog, {
        open: Boolean(confirmDeleteSite),
        onClose: () => setConfirmDeleteSite(null),
        onConfirm: async () => {
          const target = confirmDeleteSite
          setConfirmDeleteSite(null)
          if (target) await handleDeleteSite(target)
        },
        dismissOnConfirm: true,
        title: confirmDeleteSite ? `${t.confirmDeleteSiteTitle} (${confirmDeleteSite.name})` : t.confirmDeleteSiteTitle,
        description: t.confirmDeleteSiteDesc,
        confirmLabel: t.delete,
        cancelLabel: t.cancel
      }),

      // Confirm device revocation
      jsx(ConfirmDialog, {
        open: Boolean(confirmRevokeDevice),
        onClose: () => setConfirmRevokeDevice(null),
        onConfirm: async () => {
          const target = confirmRevokeDevice
          setConfirmRevokeDevice(null)
          if (target) await handleRevokeDevice(target)
        },
        dismissOnConfirm: true,
        title: confirmRevokeDevice ? `${t.confirmRevokeDeviceTitle} (${confirmRevokeDevice.name})` : t.confirmRevokeDeviceTitle,
        description: t.confirmRevokeDeviceDesc,
        confirmLabel: t.revoke,
        cancelLabel: t.cancel
      })
    ]
  })
}

function SettingsEntryPage({ ctx }) {
  const activationEpoch = useGatewayActivationEpoch()
  const queryClient = useQueryClient()
  const statusQuery = useQuery({
    queryKey: [PLUGIN_ID, 'status', activationEpoch],
    queryFn: () => ctx.rest('/status'),
    staleTime: 10_000,
    retry: 1
  })
  const lang = resolveUiLanguage(statusQuery.data?.settings?.language)
  const t = COPY[lang] || COPY.en

  return jsx('div', {
    className: 'flex flex-col gap-4',
    children: jsx(AnnotateSettingsPanel, {
      ctx,
      statusData: statusQuery.data,
      t,
      onSaved: () => void queryClient.invalidateQueries({ queryKey: [PLUGIN_ID] })
    })
  })
}

export default {
  id: PLUGIN_ID,
  name: 'Herman Annotate',
  description: 'Visual website annotations for Hermes 1.0 and Chrome — multi-site, staging/live, encrypted .herman sync.',
  defaultEnabled: true,
  register(ctx) {
    ctx.registerMany([
      {
        id: 'page',
        area: ROUTES_AREA,
        title: 'Herman Annotate',
        data: { path: ROUTE_PATH },
        render: () => jsx(HermanAnnotatePage, { ctx })
      },
      {
        id: 'nav',
        area: SIDEBAR_NAV_AREA,
        order: 43,
        data: {
          path: ROUTE_PATH,
          label: 'Herman Annotate',
          codicon: 'comment-discussion'
        }
      },
      {
        id: 'open',
        area: PALETTE_AREA,
        data: {
          id: `${PLUGIN_ID}.open`,
          label: 'Open Herman Annotate',
          keywords: ['annotate', 'herman', 'website', 'chrome', 'visual', 'staging', 'herman-annotate'],
          run: () => host.navigate(ROUTE_PATH)
        }
      }
    ])

    ctx.registerSettingsPage?.({
      id: 'settings',
      title: 'Herman Annotate',
      icon: 'comment-discussion',
      render: () => jsx(SettingsEntryPage, { ctx })
    })
  }
}
