# Builds the throwaway SAF spike APK (#2126) with plain javac/d8/aapt2/apksigner; no Gradle, no repo app code.
# Usage: pwsh -NoProfile -File build.ps1 -OutDir <absolute dir outside the repository>
param([Parameter(Mandatory)][string]$OutDir)
$ErrorActionPreference = 'Stop'
if (-not [IO.Path]::IsPathRooted($OutDir)) { throw 'OutDir must be absolute' }
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$sdk = $env:ANDROID_HOME
$bt = Join-Path $sdk 'build-tools\36.0.0'
$jar = Join-Path $sdk 'platforms\android-36\android.jar'
$jdk = 'C:\Users\yor42\.gradle\jdks\azul_systems__inc_-21-amd64-windows.2'
$env:JAVA_HOME = $jdk
New-Item -ItemType Directory -Force $OutDir | Out-Null
$cls = Join-Path $OutDir 'classes'; $dex = Join-Path $OutDir 'dex'
Remove-Item -Recurse -Force $cls, $dex -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $cls, $dex | Out-Null
$base = Join-Path $OutDir 'base.apk'
& "$bt\aapt2.exe" link -o $base --manifest (Join-Path $here 'AndroidManifest.xml') -I $jar --min-sdk-version 26 --target-sdk-version 30
if ($LASTEXITCODE) { throw 'aapt2' }
& "$jdk\bin\javac.exe" -source 8 -target 8 -Xlint:-options -cp $jar -d $cls (Get-ChildItem -Recurse -Filter *.java (Join-Path $here 'src')).FullName
if ($LASTEXITCODE) { throw 'javac' }
& "$bt\d8.bat" --lib $jar --min-api 26 --output $dex (Get-ChildItem -Recurse -Filter *.class $cls).FullName
if ($LASTEXITCODE) { throw 'd8' }
Push-Location $dex; & "$jdk\bin\jar.exe" uf $base classes.dex; Pop-Location
$al = Join-Path $OutDir 'aligned.apk'; Remove-Item $al -ErrorAction SilentlyContinue
& "$bt\zipalign.exe" -f 4 $base $al
$ks = Join-Path $OutDir 'scratch.jks'
if (-not (Test-Path $ks)) { & "$jdk\bin\keytool.exe" -genkeypair -keystore $ks -storepass spikepass -keypass spikepass -alias spike -dname 'CN=safspike' -keyalg RSA -keysize 2048 -validity 3650 }
$out = Join-Path $OutDir 'safspike.apk'
& "$bt\apksigner.bat" sign --ks $ks --ks-pass pass:spikepass --key-pass pass:spikepass --out $out $al
if ($LASTEXITCODE) { throw 'apksigner' }
(Get-FileHash $out -Algorithm SHA256).Hash
