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

# Channel logos: an image named logo/cover/channel inside each channel folder
$logos = [ordered]@{}
Get-ChildItem -LiteralPath $base -Directory | ForEach-Object {
  $img = Get-ChildItem -LiteralPath $_.FullName -File |
    Where-Object { $_.Name -match '^(logo|cover|channel|\u0634\u0639\u0627\u0631)\.(png|jpe?g|webp|gif)$' } | Select-Object -First 1
  if ($img) { $logos[$_.Name] = $_.Name + '/' + $img.Name }
}

$json = ConvertTo-Json -InputObject $items -Compress
if (-not $json) { $json = '[]' }
$logoJson = ConvertTo-Json -InputObject $logos -Compress
if (-not $logoJson) { $logoJson = '{}' }
$out = Join-Path $root 'videos.js'
[IO.File]::WriteAllText($out, "window.VIDEOS = $json;`nwindow.CHANNEL_LOGOS = $logoJson;", (New-Object System.Text.UTF8Encoding $false))
Write-Host ("Found " + $items.Count + " videos.")

Start-Process -FilePath (Join-Path $root 'index.html')
