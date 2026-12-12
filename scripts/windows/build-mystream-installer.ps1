[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$Launcher,
    [Parameter(Mandatory)] [string]$OutputDirectory,
    [string]$WixDirectory = "${env:ProgramFiles(x86)}\WiX Toolset v3.14\bin"
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$launcher = (Resolve-Path -LiteralPath $Launcher).Path
$output = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$now = [DateTime]::UtcNow
$version = '{0}.{1}.{2}' -f ($now.Year - 2000), $now.Month, (($now.Day - 1) * 1440 + $now.Hour * 60 + $now.Minute)
$object = Join-Path $output 'myStream-Setup.wixobj'
$wixSource = Join-Path $PSScriptRoot 'myStream-Setup.wxs'
$msi = Join-Path $output 'myStream-Setup.msi'
$license = Join-Path $output 'license.rtf'
$text = Get-Content -Raw -LiteralPath (Join-Path $root 'LICENSE-MIT')
$slash = [string][char]92
$text = $text.Replace($slash, ($slash + $slash)).Replace('{', ($slash + '{')).Replace('}', ($slash + '}'))
$text = $text.Replace([string][char]13, '').Replace([string][char]10, ($slash + 'par '))
[IO.File]::WriteAllText($license, ('{' + $slash + 'rtf1' + $slash + 'ansi ' + $text + '}'))
& (Join-Path $WixDirectory 'candle.exe') -nologo -arch x64 "-dVersion=$version" "-dLauncher=$launcher" "-dRoot=$root" "-dLicenseRtf=$license" -out $object $wixSource
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& (Join-Path $WixDirectory 'light.exe') -nologo -ext WixUIExtension -ext WixUtilExtension -out $msi $object
exit $LASTEXITCODE
