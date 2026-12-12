<#
.SYNOPSIS
  Removes Herman Annotate plugin files from Hermes Desktop on Windows (keeps plugin-data intact).
#>
param(
  [string]$HermesHome = $(if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' })
)

$ErrorActionPreference = 'Stop'
$PluginId = 'herman-annotate'

foreach ($sub in @('desktop-plugins', 'plugins')) {
  $Target = Join-Path (Join-Path $HermesHome $sub) $PluginId
  if (Test-Path $Target) {
    Remove-Item -Recurse -Force -Path $Target
    Write-Host "Removed $Target"
  }
}

Write-Host "User data in $HermesHome\plugin-data\$PluginId was preserved."
