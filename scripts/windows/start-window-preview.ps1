[CmdletBinding(DefaultParameterSetName = 'List')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Serve')]
    [ValidateRange(1, [int]::MaxValue)]
    [int]$AppProcessId,

    [Parameter(Mandatory, ParameterSetName = 'Pair')]
    [switch]$Pair
)

$ErrorActionPreference = 'Stop'
$nativePort = 48100
$managementPort = 48101

if ($PSCmdlet.ParameterSetName -eq 'List') {
    Get-Process | Where-Object MainWindowHandle -NE 0 |
        Sort-Object ProcessName, Id | Select-Object Id, ProcessName, MainWindowTitle
    return
}

$hostExe = Join-Path $PSScriptRoot 'punktfunk-host.exe'
$workerExe = Join-Path $PSScriptRoot 'punktfunk-capture-worker.exe'
if (!(Test-Path -LiteralPath $hostExe -PathType Leaf) -or !(Test-Path -LiteralPath $workerExe -PathType Leaf)) {
    throw 'Extract the complete myStream Windows host preview before running this script.'
}

$savedConfig = $env:PUNKTFUNK_CONFIG_DIR
$savedWindow = $env:PUNKTFUNK_SINGLE_WINDOW
try {
    $env:PUNKTFUNK_CONFIG_DIR = Join-Path $env:LOCALAPPDATA 'myStream\WindowPreview'
    if ($Pair) {
        & $hostExe ctl pair arm --preset view
    } else {
        $app = Get-Process -Id $AppProcessId
        $window = $app.MainWindowHandle.ToInt64()
        if ($window -le 0 -or $app.SessionId -ne (Get-Process -Id $PID).SessionId) {
            throw 'Open the app on this Windows desktop and select its process again.'
        }
        $env:PUNKTFUNK_SINGLE_WINDOW = '{0}:{1}' -f $app.Id, $window
        Write-Host "Sharing $($app.MainWindowTitle) on port $nativePort. Keep this window open while testing."
        & $hostExe serve --native-port $nativePort --mgmt-bind "127.0.0.1:$managementPort"
    }
    if ($LASTEXITCODE -ne 0) { throw "myStream exited with code $LASTEXITCODE." }
} finally {
    $env:PUNKTFUNK_CONFIG_DIR = $savedConfig
    $env:PUNKTFUNK_SINGLE_WINDOW = $savedWindow
}
