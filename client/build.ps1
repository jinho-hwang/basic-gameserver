<#
.SYNOPSIS
  오델로 AIR 클라이언트 빌드/실행 스크립트.

.EXAMPLE
  .\build.ps1                 # 컴파일 후 데스크톱(adl)으로 실행
  .\build.ps1 -NoRun          # 컴파일만
  .\build.ps1 -Release        # 릴리스(디버그 정보 없음) 컴파일
  .\build.ps1 -Apk -Release   # 배포용(데모) APK → bin\Othello.apk
  .\build.ps1 -Apk            # 디버그 APK
  .\build.ps1 -Apk -Release -Cert D:\keys\real.p12 -StorePass ****   # 다른 인증서로 서명

  -Cert 를 주지 않으면 certs\demo.p12 와 certs\demo.p12.password(데모용 자체 서명 인증서)를 쓴다.
  같은 앱을 업데이트 설치하려면 항상 같은 인증서로 서명해야 하므로 certs 폴더를 잃어버리지 말 것.
#>
param(
    [string]$AirSdk = "D:\SDK\AIR\AIRSDK_51.5.1",
    [string]$JavaHome = "D:\SDK\jdk-17",
    [switch]$Release,
    [switch]$NoRun,
    [switch]$Apk,
    [string]$Cert,
    [string]$StorePass,
    [ValidateSet("armv7", "armv8", "x86", "x64", "all")]
    [string]$Arch = "armv8",
    [string]$AndroidSdk = "D:\SDK\Android",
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
    "-define=CONFIG::DEV,$debug" `
    "-swf-version=51" `
    "$root\src\Main.as"
if ($LASTEXITCODE -ne 0) { throw "컴파일 실패" }
Copy-Item "$root\Othello-app.xml" "$bin\Othello-app.xml" -Force
Copy-Item "$root\icons" "$bin" -Recurse -Force

# 2) Android 패키징
if ($Apk) {
    if (-not $Cert) {
        $Cert = Join-Path $root "certs\demo.p12"
        if (-not $StorePass) { $StorePass = (Get-Content (Join-Path $root "certs\demo.p12.password") -Raw).Trim() }
    }
    if (-not (Test-Path $Cert)) { throw "인증서가 없습니다: $Cert" }
    if (-not $StorePass) { throw "-StorePass 가 필요합니다" }
    $target = if ($Release) { "apk" } else { "apk-debug" }
    Push-Location $bin
    try {
        Remove-Item Othello.apk -ErrorAction SilentlyContinue
        & "$AirSdk\bin\adt.bat" -package -target $target -arch $Arch `
            -storetype pkcs12 -keystore $Cert -storepass $StorePass `
            Othello.apk Othello-app.xml -platformsdk $AndroidSdk Othello.swf icons
        if ($LASTEXITCODE -ne 0) { throw "APK 패키징 실패" }
    } finally { Pop-Location }
    $size = [math]::Round((Get-Item "$bin\Othello.apk").Length / 1MB, 1)
    Write-Host "APK: $bin\Othello.apk ($size MB, $target, $Arch)"
    return
}

# 3) 데스크톱 실행
if (-not $NoRun) {
    $adlArgs = @("-profile", "extendedDesktop", "$bin\Othello-app.xml", $bin)
    if ($AppArgs.Count -gt 0) { $adlArgs += "--"; $adlArgs += $AppArgs }
    & "$AirSdk\bin\adl.exe" @adlArgs
}
