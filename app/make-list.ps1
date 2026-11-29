# Builds videos.js from the files inside the "video" folder, then opens index.html
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$videoDir = Join-Path $root 'video'
if (-not (Test-Path -LiteralPath $videoDir)) { New-Item -ItemType Directory -Path $videoDir | Out-Null }

$exts = @('.mp4', '.webm', '.ogg', '.ogv', '.m4v', '.mov', '.mkv')
$base = (Resolve-Path -LiteralPath $videoDir).ProviderPath.TrimEnd('\')
$items = @(
  Get-ChildItem -LiteralPath $base -Recurse -File |
    Where-Object { $exts -contains $_.Extension.ToLower() } |
    Sort-Object FullName |
    ForEach-Object {
      [pscustomobject]@{ path = ($_.FullName.Substring($base.Length + 1) -replace '\\', '/') }
    }
)

$json = ConvertTo-Json -InputObject $items -Compress
if (-not $json) { $json = '[]' }
$out = Join-Path $root 'videos.js'
[IO.File]::WriteAllText($out, "window.VIDEOS = $json;", (New-Object System.Text.UTF8Encoding $false))
Write-Host ("Found " + $items.Count + " videos.")

Start-Process -FilePath (Join-Path $root 'index.html')
