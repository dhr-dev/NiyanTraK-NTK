$ErrorActionPreference = "Stop"
$version = "0.2.12"
$url = "https://github.com/namazso/PawnIO.Modules/releases/download/$version/release_0_2_12.zip"
$expectedSha256 = "09698897ce19b92f1043a2e322cfcf0b1fe823e0b576971b178a65244fb0af9d"
$root = Split-Path -Parent $PSScriptRoot
$destination = Join-Path $root "src-tauri/resources/pawnio"
$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("niyantrak-pawnio-" + [guid]::NewGuid())
$archive = Join-Path $temp "modules.zip"
New-Item -ItemType Directory -Path $temp -Force | Out-Null
try {
    Invoke-WebRequest -Uri $url -OutFile $archive
    $actual = (Get-FileHash -Path $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $expectedSha256) { throw "PawnIO.Modules archive SHA-256 mismatch." }
    $extract = Join-Path $temp "extracted"
    Expand-Archive -Path $archive -DestinationPath $extract -Force
    $module = Get-ChildItem -Path $extract -File -Recurse |
        Where-Object { $_.BaseName -eq "RyzenSMU" -and $_.Extension -in @(".bin", ".amx") } |
        Select-Object -First 1
    if (-not $module) { throw "Pinned PawnIO release does not contain the RyzenSMU module binary." }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Copy-Item $module.FullName (Join-Path $destination "RyzenSMU.bin") -Force
    Write-Host "Verified and staged PawnIO RyzenSMU module $version."
}
finally {
    Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue
}
