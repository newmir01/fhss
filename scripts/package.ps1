param(
    [string] $Tag = ''
)

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$extension = Join-Path $project 'extension'
$manifest = Get-Content -LiteralPath (Join-Path $extension 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $manifest.version

if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw "Invalid extension version: $version"
}
if ($Tag -and $Tag -cne "v$version") {
    throw "Tag $Tag does not match manifest version $version."
}

$instructions = Get-ChildItem -LiteralPath $project -Filter '*FHSS.txt' -File
if (@($instructions).Count -ne 1) {
    throw 'Expected one FHSS instructions file in the project root.'
}
$dist = Join-Path $project 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$archive = Join-Path $dist "FHSS-$version.zip"
Compress-Archive -Path (Join-Path $extension '*'), $instructions.FullName -DestinationPath $archive -Force
Write-Output $archive
