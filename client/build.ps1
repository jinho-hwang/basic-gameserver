<#
.SYNOPSIS
  오델로 AIR 클라이언트 빌드/실행 스크립트.

.EXAMPLE
  .\build.ps1                 # 컴파일 후 데스크톱(adl)으로 실행
  .\build.ps1 -NoRun          # 컴파일만
  .\build.ps1 -Release        # 릴리스(디버그 정보 없음) 컴파일
  .\build.ps1 -Apk -Cert my.p12 -StorePass ****   # Android APK 패키징
#>
param(
    [string]$AirSdk = "D:\SDK\AIR\AIRSDK_51.5.1",
    [string]$JavaHome = "D:\SDK\jdk-17",
    [switch]$Release,
    [switch]$NoRun,
    [switch]$Apk,
    [string]$Cert,
    [string]$StorePass,
    [string[]]$AppArgs = @()
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$bin = Join-Path $root "bin"
New-Item -ItemType Directory -Force $bin | Out-Null

$env:JAVA_HOME = $JavaHome
$env:PATH = "$JavaHome\bin;$env:PATH"

# 1) 컴파일
$debug = if ($Release) { "false" } else { "true" }
& "$AirSdk\bin\amxmlc.bat" `
    "-source-path=$root\src" `
    "-output=$bin\Othello.swf" `
    "-debug=$debug" `
    "-swf-version=51" `
    "$root\src\Main.as"
if ($LASTEXITCODE -ne 0) { throw "컴파일 실패" }
Copy-Item "$root\Othello-app.xml" "$bin\Othello-app.xml" -Force

# 2) Android 패키징
if ($Apk) {
    if (-not $Cert) { throw "-Cert <p12 인증서 경로> 가 필요합니다" }
    $target = if ($Release) { "apk-captive-runtime" } else { "apk-debug" }
    Push-Location $bin
    try {
        & "$AirSdk\bin\adt.bat" -package -target $target -arch armv8 `
            -storetype pkcs12 -keystore $Cert -storepass $StorePass `
            Othello.apk Othello-app.xml Othello.swf
        if ($LASTEXITCODE -ne 0) { throw "APK 패키징 실패" }
    } finally { Pop-Location }
    Write-Host "APK: $bin\Othello.apk"
    return
}

# 3) 데스크톱 실행
if (-not $NoRun) {
    $adlArgs = @("-profile", "extendedDesktop", "$bin\Othello-app.xml", $bin)
    if ($AppArgs.Count -gt 0) { $adlArgs += "--"; $adlArgs += $AppArgs }
    & "$AirSdk\bin\adl.exe" @adlArgs
}
