# Starts a built app on a throwaway profile and requires the loader and every core extension to report healthy.
#   boot-test.ps1 -App path\to\app               launch an already built app (opens a window)
#   boot-test.ps1 -Log path\to\cdx.log          only judge an existing log
param([string]$App, [string]$Log, [int]$TimeoutSeconds = 120, [int]$SurviveSeconds = 15)
$ErrorActionPreference = 'Stop'

$core = Get-ChildItem (Join-Path $PSScriptRoot '..\extensions\*\manifest.json') |
  Where-Object { (Get-Content -Raw $_ | ConvertFrom-Json).core } | ForEach-Object { $_.Directory.Name }

# -> what is still missing from the log; nothing when the start was healthy
function Get-Problems([string[]]$lines) {
  foreach ($want in 'electron hooks installed', 'source hook installed') {
    if (-not ($lines -match [regex]::Escape($want))) { "no '$want' line" }
  }
  $ready = $lines -match ' ready; extensions: ' | Select-Object -Last 1
  if (-not $ready) { "no 'ready' line" }
  else {
    $status = ($ready -split ' ready; extensions: ', 2)[1] | ConvertFrom-Json
    foreach ($name in $core) {
      if ($status.$name.state -ne 'ok') { "core extension ${name}: $($status.$name.state) $($status.$name.error)" }
    }
  }
  # proves a claude page loaded and the Settings panel script ran in it
  if (-not ($lines -match ' settings-panel page ran: ')) { "settings-panel never ran in a page" }
}

if ($Log) {
  $problems = @(Get-Problems (Get-Content $Log))
} else {
  if (-not $App) { throw 'pass -App or -Log' }
  $work = Join-Path ([IO.Path]::GetTempPath()) ('cdx-boot-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  $data = Join-Path $work 'userdata'
  New-Item -ItemType Directory -Force $data | Out-Null
  $p = Start-Process (Join-Path $App 'claude.exe') -ArgumentList "--user-data-dir=$data" -PassThru
  $cdxLog = Join-Path $data 'cdx.log'
  try {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
      Start-Sleep -Seconds 3
      $lines = @(if (Test-Path $cdxLog) { Get-Content $cdxLog })
      $problems = @(Get-Problems $lines)
    } while ($problems -and -not $p.HasExited -and (Get-Date) -lt $deadline)
    if (-not $problems) { Start-Sleep -Seconds $SurviveSeconds }
    if ($p.HasExited) { $problems += "claude.exe exited with code $($p.ExitCode)" }
    Write-Host '--- cdx.log ---'
    if (Test-Path $cdxLog) { Get-Content $cdxLog | Write-Host }
  } finally {
    if (-not $p.HasExited) { taskkill /T /F /PID $p.Id | Out-Null } # only the tree this script started
  }
}
if ($problems) { $problems | ForEach-Object { Write-Host "FAIL: $_" }; exit 1 }
Write-Host "PASS: loader and core extensions ($($core -join ', ')) started"
