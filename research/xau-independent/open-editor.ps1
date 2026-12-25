param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:47831/'
$expected = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'editor-index.json') | ConvertFrom-Json).digest
function Test-ZoneEditor {
    try {
        $health = Invoke-RestMethod -Uri ($url + 'health') -TimeoutSec 2
    } catch { return $false }
    if ($health.app -ne 'tickspire-zone-editor' -or $health.batch -ne $expected) {
        throw 'Another app or review batch is using port 47831.'
    }
    return $true
}
if (-not (Test-ZoneEditor)) {
    $root = (Get-Item -LiteralPath $PSScriptRoot).Parent.Parent.FullName
    $node = (Get-Command node.exe).Source
    $server = Start-Process -FilePath $node -WorkingDirectory $root -ArgumentList 'research/xau-independent/editor-server.mjs' -WindowStyle Hidden -PassThru
    for ($i = 0; $i -lt 16; $i++) {
        Start-Sleep -Milliseconds 250
        if (Test-ZoneEditor) { break }
        if ($server.HasExited) { throw 'Zone editor stopped. Run node research/xau-independent/editor-server.mjs to see the error.' }
    }
    if (-not (Test-ZoneEditor)) { throw 'Could not connect to the local review server.' }
}
Write-Output ("Tickspire zone review at " + $url)
if (-not $NoBrowser) { Start-Process -FilePath $url }
