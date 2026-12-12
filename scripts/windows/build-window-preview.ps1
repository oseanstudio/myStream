[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$RuntimeDirectory,
    [string]$ClientRuntimeDirectory = $RuntimeDirectory,
    [Parameter(Mandatory)] [string]$OutputFile
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$source = Join-Path $PSScriptRoot 'WindowPreview.cs'
$updater = Join-Path $PSScriptRoot 'PreviewUpdate.cs'
$pairing = Join-Path $PSScriptRoot 'PairingRequest.cs'
$messages = Join-Path $repo 'l10n/messages/tools/en.json'
$icon = Join-Path $repo 'packaging/windows/branding/punktfunk.ico'
$compiler = "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
$runtime = Join-Path ([IO.Path]::GetTempPath()) ('myStream-runtime-' + [guid]::NewGuid().ToString('N') + '.zip')
$build = [IO.Path]::GetTempFileName()
$foundation = [IO.Path]::GetTempFileName()
$redistributable = [IO.Path]::GetTempFileName()
try {
    $revision = git -C $repo rev-parse --short=12 HEAD
    if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[a-f0-9]{12}$') { throw 'read source revision' }
    [IO.File]::WriteAllText($build, "$revision|$([DateTimeOffset]::UtcNow.ToString('o'))")
    $package = 'https://api.nuget.org/v3-flatcontainer/microsoft.windowsappsdk.foundation/2.6.4/microsoft.windowsappsdk.foundation.2.6.4.nupkg'
    & "$env:WINDIR/System32/curl.exe" --fail --silent --show-error --location --max-time 45 --output $foundation $package
    if ($LASTEXITCODE -ne 0) { throw 'download the Windows App SDK bootstrap package' }
    if ((Get-FileHash -LiteralPath $foundation).Hash -ne 'D23B968700025000F93D38107708A9771B18DBE0FAE57E9843C310556CF84091') {
        throw 'verify the Windows App SDK bootstrap package'
    }
    $redist = 'https://aka.ms/windowsappsdk/2.6/2.6.4/windowsappruntimeinstall-x64.exe'
    & "$env:WINDIR/System32/curl.exe" --fail --silent --show-error --location --max-time 120 --output $redistributable $redist
    if ($LASTEXITCODE -ne 0) { throw 'download the Windows App Runtime installer' }
    if ((Get-FileHash -LiteralPath $redistributable).Hash -ne '9BF9C28BFA745A5D3C88B3DA29B5C7BEC0DC88B42FAFA3F918EF0B85EA9BBA33') {
        throw 'verify the Windows App Runtime installer'
    }
    $zip = [IO.Compression.ZipFile]::Open($runtime, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in @('punktfunk-host.exe', 'punktfunk-capture-worker.exe')) {
            $path = (Resolve-Path -LiteralPath (Join-Path $RuntimeDirectory $name)).Path
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, $path, $name, [IO.Compression.CompressionLevel]::Optimal)
        }
        foreach ($name in @('punktfunk-client-windows.exe', 'punktfunk-session.exe', 'SDL3.dll')) {
            $path = (Resolve-Path -LiteralPath (Join-Path $ClientRuntimeDirectory $name)).Path
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, $path, $name, [IO.Compression.CompressionLevel]::Optimal)
        }
        $font = Join-Path $repo 'clients/windows/packaging/assets/lucide.ttf'
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $font, 'Assets/lucide.ttf')
        $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $zip, $redistributable, 'WindowsAppRuntimeInstall.exe', [IO.Compression.CompressionLevel]::Optimal)
        $nuget = [IO.Compression.ZipFile]::OpenRead($foundation)
        try {
            $bootstrap = $nuget.GetEntry('runtimes/win-x64/native/Microsoft.WindowsAppRuntime.Bootstrap.dll').Open()
            $part = $zip.CreateEntry('Microsoft.WindowsAppRuntime.Bootstrap.dll').Open()
            try { $bootstrap.CopyTo($part) } finally { $part.Dispose(); $bootstrap.Dispose() }
        } finally {
            $nuget.Dispose()
        }
    } finally {
        $zip.Dispose()
    }
    & $compiler /nologo /target:winexe /optimize+ "/out:$OutputFile" "/win32icon:$icon" /reference:System.Web.Extensions.dll `
        /reference:System.IO.Compression.dll "/resource:$messages,myStream.messages.json" `
        "/resource:$runtime,myStream.runtime.zip" "/resource:$build,myStream.build.txt" $source $updater $pairing
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if (Test-Path -LiteralPath $runtime -PathType Leaf) { Remove-Item -LiteralPath $runtime }
    Remove-Item -LiteralPath $build
    Remove-Item -LiteralPath $foundation
    Remove-Item -LiteralPath $redistributable
}
