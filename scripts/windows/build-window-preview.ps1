[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$RuntimeDirectory,
    [Parameter(Mandatory)] [string]$OutputFile
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$source = Join-Path $PSScriptRoot 'WindowPreview.cs'
$updater = Join-Path $PSScriptRoot 'PreviewUpdate.cs'
$messages = Join-Path $repo 'l10n/messages/tools/en.json'
$icon = Join-Path $repo 'packaging/windows/branding/punktfunk.ico'
$compiler = "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
$runtime = Join-Path ([IO.Path]::GetTempPath()) ('myStream-runtime-' + [guid]::NewGuid().ToString('N') + '.zip')
$build = [IO.Path]::GetTempFileName()
try {
    $revision = git -C $repo rev-parse --short=12 HEAD
    if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[a-f0-9]{12}$') { throw 'read source revision' }
    [IO.File]::WriteAllText($build, "$revision|$([DateTimeOffset]::UtcNow.ToString('o'))")
    $zip = [IO.Compression.ZipFile]::Open($runtime, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in @('punktfunk-host.exe', 'punktfunk-capture-worker.exe')) {
            $path = (Resolve-Path -LiteralPath (Join-Path $RuntimeDirectory $name)).Path
            $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, $path, $name, [IO.Compression.CompressionLevel]::Optimal)
        }
    } finally {
        $zip.Dispose()
    }
    & $compiler /nologo /target:winexe /optimize+ "/out:$OutputFile" "/win32icon:$icon" /reference:System.Web.Extensions.dll `
        /reference:System.IO.Compression.dll "/resource:$messages,myStream.messages.json" `
        "/resource:$runtime,myStream.runtime.zip" "/resource:$build,myStream.build.txt" $source $updater
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if (Test-Path -LiteralPath $runtime -PathType Leaf) { Remove-Item -LiteralPath $runtime }
    Remove-Item -LiteralPath $build
}
