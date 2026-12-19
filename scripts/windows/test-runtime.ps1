$ErrorActionPreference = 'Stop'
$test = Join-Path ([IO.Path]::GetTempPath()) ("myStream-test-" + [guid]::NewGuid().ToString("N") + ".exe")
try {
    & "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:exe /main:RuntimeTest "/out:$test" `
        /reference:System.IO.Compression.dll /reference:System.Web.Extensions.dll `
        "$PSScriptRoot\WindowPreview.cs" "$PSScriptRoot\PreviewUpdate.cs" "$PSScriptRoot\PairingRequest.cs" "$PSScriptRoot\test-runtime.cs"
    if ($LASTEXITCODE -ne 0) { throw 'compile runtime test' }
    & $test
    if ($LASTEXITCODE -ne 0) { throw 'runtime test failed' }
    Write-Output 'Runtime tests passed'
} finally {
    if (Test-Path -LiteralPath $test) { Remove-Item -LiteralPath $test }
}
