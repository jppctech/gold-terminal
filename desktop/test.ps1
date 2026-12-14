param([ValidateSet('Normal','Early','Crash')][string]$Mode = 'Normal', [switch]$RequireMT5)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'bin\Tickspire.exe'
$log = Join-Path $env:LOCALAPPDATA 'Tickspire\session.log'
function Test-TickspirePort {
    $client = [Net.Sockets.TcpClient]::new()
    try { $client.Connect('127.0.0.1',38473); return $true }
    catch { return $false }
    finally { $client.Dispose() }
}
if ((Get-Process -Name Tickspire -ErrorAction SilentlyContinue) -or (Test-TickspirePort)) {
    throw 'Close the existing Tickspire session before testing.'
}
$mt5 = @(Get-Process -Name terminal64 -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$existingPython = @(Get-Process -Name python -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$app = Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
$serverId = $null
$owned = @()
try {
    $until = (Get-Date).AddSeconds(40)
    do {
        Start-Sleep -Milliseconds 120
        if ($app.HasExited) { throw 'Window exited before startup.' }
        if (!(Test-Path -LiteralPath $log)) { continue }
        $session = Get-Content -LiteralPath $log -Raw
        if ($session -notmatch "Tickspire PID $($app.Id)\b") { continue }
        if ($session -match 'Server PID (\d+)') { $serverId = [int] $Matches[1] }
        if ($session -match 'Workspace unavailable|Startup error') { throw "Launch failed. $session" }
        $ready = $session -match 'Workspace ready' -and (!$RequireMT5 -or $session -match 'MT5 live and history connected')
        if ($serverId -and ($Mode -eq 'Early' -or $ready)) { break }
    } while ((Get-Date) -lt $until)
    if (!$serverId -or ($Mode -ne 'Early' -and !$ready)) {
        throw "Workspace did not load. $session"
    }
    $owned += $serverId
    if ($Mode -ne 'Early') {
        $result = & curl.exe --max-time 4 -s -o NUL -w "%{http_code}" http://127.0.0.1:38473/api/status
        if ($result -ne '403') { throw "Expected an unauthorized request to return 403, got $result" }
        $duplicate = Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
        if (!$duplicate.WaitForExit(3500) -or $duplicate.ExitCode -ne 0) { throw 'Duplicate window opened.' }
        $workers = @(Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.ProcessId -notin $existingPython })
        $owned += @($workers | Where-Object { $_.ParentProcessId -eq $serverId } | ForEach-Object { $_.ProcessId })
        $owned += @($workers | Where-Object { $_.ParentProcessId -in $owned -and $_.ProcessId -notin $owned } | ForEach-Object { $_.ProcessId })
        Write-Host "Owned server and Python PIDs $owned"
        if ($RequireMT5 -and $owned.Count -lt 3) { throw 'Missing live or history worker.' }
    }
    if ($Mode -eq 'Crash') {
        $app.Kill()
    } elseif (!$app.CloseMainWindow()) {
        throw 'No main window found.'
    }
    if (!$app.WaitForExit(14000)) { throw 'App did not exit.' }
    $session = Get-Content -LiteralPath $log -Raw
    Write-Host $session
    if ($Mode -ne 'Crash' -and ($session -notmatch 'Server exit 0' -or $app.ExitCode -ne 0)) {
        throw 'Shutdown was not clean.'
    }
    if ($Mode -eq 'Normal' -and $session -notmatch 'Workspace flush complete') { throw 'Workspace did not finish saving.' }
    Start-Sleep -Milliseconds 800
    if (Test-TickspirePort) { throw 'Port is still in use.' }
    foreach ($id in $owned) {
        if (Get-Process -Id $id -ErrorAction SilentlyContinue) { throw "PID $id did not exit." }
    }
    foreach ($id in $mt5) {
        if (!(Get-Process -Id $id -ErrorAction SilentlyContinue)) { throw 'MT5 exited.' }
    }
    Write-Host "Passed $Mode shutdown. Port released, owned processes gone, pre-existing MT5 preserved."
} finally {
    if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(10000)) { $app.Kill() }
    }
}
