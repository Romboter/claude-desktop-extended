# Claude Desktop Extended: install or update on Windows.
#   irm https://github.com/Romboter/claude-desktop-extended/releases/latest/download/install.ps1 | iex
# Published as install.ps1 by .github/workflows/release.yml, which fills in the @...@ values.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'   # Windows PowerShell downloads crawl with the bar on
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

    $base = '@BASE@'
    $payload = 'cdx-payload-@PAYLOAD@.zip'
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $patcher = "cdx-patcher-$arch.exe"
    $hashes = @{
        'cdx-patcher-x64.exe'   = '@SHA_X64@'
        'cdx-patcher-arm64.exe' = '@SHA_ARM64@'
    }

    # its own folder, apart from the zip installs this replaces
    $root = Join-Path $env:LOCALAPPDATA 'Programs\Claude Extended Patched'
    $dl = Join-Path $root 'download'
    New-Item -ItemType Directory -Force $dl | Out-Null

    foreach ($name in $patcher, $payload, "$payload.sig") {
        Write-Host "downloading $name"
        Invoke-WebRequest -UseBasicParsing "$base/$name" -OutFile (Join-Path $dl $name)
    }
    # the patcher checks the payload's signature; this checks the patcher
    $exe = Join-Path $dl $patcher
    if ((Get-FileHash $exe -Algorithm SHA256).Hash -ne $hashes[$patcher]) {
        Remove-Item $exe
        throw "$patcher does not match this script; nothing was installed"
    }

    $app = Join-Path $root 'app'
    $verb = if (Test-Path $app) { 'update' } else { 'install' }
    & $exe $verb $root (Join-Path $dl $payload)
    if ($LASTEXITCODE -ne 0) { throw "$verb failed" }

    if (-not $env:CDX_NO_SHORTCUT) {
        $link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Claude Extended.lnk'
        $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        $lnk.TargetPath = Join-Path $app 'claude.exe'
        $lnk.WorkingDirectory = $app
        $lnk.Save()
    }
    Write-Host 'Done. Start Claude Extended from the Start Menu.'
}
