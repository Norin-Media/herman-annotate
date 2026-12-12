<#
.SYNOPSIS
  Installs Herman Annotate (unified Hermes 1.0 plugin) into Hermes Desktop on Windows.
.EXAMPLE
  .\scripts\install-windows.ps1
#>
param(
  [string]$HermesHome = $(if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }),
  [switch]$DesktopOnly
)

$ErrorActionPreference = 'Stop'

$PluginId = 'herman-annotate'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$SourceDesktop = Join-Path (Join-Path $RepoRoot 'desktop') 'plugin.js'

if (-not (Test-Path $SourceDesktop)) {
  throw "Missing $SourceDesktop. Run 'node scripts/build-plugin.mjs' first."
}

$DesktopDir = Join-Path (Join-Path $HermesHome 'desktop-plugins') $PluginId
New-Item -ItemType Directory -Force -Path $DesktopDir | Out-Null
Copy-Item -Force -Path $SourceDesktop -Destination (Join-Path $DesktopDir 'plugin.js')
Write-Host "Installed Desktop UI plugin: $DesktopDir\plugin.js"

if (-not $DesktopOnly) {
  $PluginDir = Join-Path (Join-Path $HermesHome 'plugins') $PluginId
  New-Item -ItemType Directory -Force -Path (Join-Path $PluginDir 'core') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $PluginDir 'dashboard') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path $PluginDir 'desktop') | Out-Null
  New-Item -ItemType Directory -Force -Path (Join-Path (Join-Path $PluginDir 'skills') 'visual-edit') | Out-Null

  foreach ($file in @('plugin.yaml', '__init__.py', 'adapter.py', 'annotate_tools.py', 'LICENSE')) {
    Copy-Item -Force -Path (Join-Path $RepoRoot $file) -Destination (Join-Path $PluginDir $file)
  }
  Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $PluginDir 'tools.py')
  Copy-Item -Force -Path (Join-Path $RepoRoot 'core\*.py') -Destination (Join-Path $PluginDir 'core')
  Copy-Item -Force -Path (Join-Path $RepoRoot 'dashboard\manifest.json') -Destination (Join-Path $PluginDir 'dashboard\manifest.json')
  Copy-Item -Force -Path (Join-Path $RepoRoot 'dashboard\plugin_api.py') -Destination (Join-Path $PluginDir 'dashboard\plugin_api.py')
  Copy-Item -Force -Path (Join-Path $RepoRoot 'skills\visual-edit\SKILL.md') -Destination (Join-Path $PluginDir 'skills\visual-edit\SKILL.md')
  Copy-Item -Force -Path $SourceDesktop -Destination (Join-Path $PluginDir 'desktop\plugin.js')
  Write-Host "Installed unified Hermes plugin: $PluginDir"

  $ConfigFile = Join-Path $HermesHome 'config.yaml'
  $PythonCandidates = @(
    (Join-Path $HermesHome 'hermes-agent\.venv\Scripts\python.exe'),
    (Join-Path $HermesHome 'hermes-agent\venv\Scripts\python.exe')
  )
  $ToolsDir = Join-Path $HermesHome 'tools'
  if (Test-Path $ToolsDir) {
    Get-ChildItem -Path $ToolsDir -Directory -Filter 'python*' -ErrorAction SilentlyContinue | ForEach-Object {
      $PythonCandidates += (Join-Path $_.FullName 'python.exe')
    }
  }
  $PythonExe = $PythonCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ((Test-Path $ConfigFile) -and $PythonExe) {
    & $PythonExe -c "
from pathlib import Path
p = Path(r'$ConfigFile')
def apply(d):
    en = d.setdefault('plugins', {}).setdefault('enabled', [])
    if 'herman-annotate' not in en:
        en.append('herman-annotate')
    dis = d.get('plugins', {}).get('disabled')
    if isinstance(dis, list) and 'herman-annotate' in dis:
        dis.remove('herman-annotate')
    plat = d.setdefault('platforms', {}).setdefault('herman_annotate', {})
    if 'enabled' not in plat:
        plat['enabled'] = True
try:
    from ruamel.yaml import YAML
    y = YAML()
    d = y.load(p.read_text(encoding='utf-8')) or {}
    apply(d)
    with p.open('w', encoding='utf-8') as f:
        y.dump(d, f)
except ModuleNotFoundError:
    import yaml
    d = yaml.safe_load(p.read_text(encoding='utf-8')) or {}
    apply(d)
    p.write_text(yaml.safe_dump(d, sort_keys=False, allow_unicode=True), encoding='utf-8')
print('Enabled herman-annotate and platform herman_annotate in config.yaml')
"
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "Files were copied, but updating $ConfigFile failed (exit code $LASTEXITCODE). Enable 'herman-annotate' manually in Hermes -> Capabilities -> Plugins."
    }
  } elseif (Test-Path $ConfigFile) {
    Write-Warning "Files were copied, but no Hermes Python environment was found under $HermesHome. Enable 'herman-annotate' under plugins.enabled and platforms.herman_annotate.enabled: true in $ConfigFile."
  } else {
    Write-Warning "Files were copied, but $ConfigFile was not found yet. Enable 'herman-annotate' once Hermes initializes."
  }
}

Write-Host ''
Write-Host 'Done! Enable herman-annotate in Capabilities -> Plugins (or Ctrl+K -> "Reload desktop plugins").'
