param([switch] $Install, [switch] $ShellOnly)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$cache = Join-Path $PSScriptRoot '.build'
$bin = Join-Path $PSScriptRoot 'bin'
$exe = Join-Path $bin 'Tickspire.exe'
if (Get-Process -Name Tickspire -ErrorAction SilentlyContinue) {
    throw 'Close Tickspire before updating the app.'
}
$null = New-Item -ItemType Directory -Force -Path $cache,$bin
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (!(Test-Path -LiteralPath $compiler)) { throw 'Install .NET Framework 4.8 for Windows x64 first.' }

# Pinned stable Microsoft WebView2 SDK. The Evergreen runtime is provided by Windows.
$version = '1.0.4370.26'
$hash = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
$zip = Join-Path $cache 'webview2.zip'
function Test-WebViewPackage {
    if (!(Test-Path -LiteralPath $zip)) { return $false }
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try {
        $digest = $algorithm.ComputeHash([IO.File]::ReadAllBytes($zip))
        return [BitConverter]::ToString($digest).Replace('-', '') -eq $hash
    } finally { $algorithm.Dispose() }
}
if (!(Test-WebViewPackage)) {
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
}
if (!(Test-WebViewPackage)) { throw 'WebView2 package integrity check failed.' }
$files = @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
           'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt', 'NOTICE.txt')
& tar.exe -xf $zip -C $cache @files
if ($LASTEXITCODE) { throw 'Unable to extract WebView2.' }
foreach ($file in $files) { Copy-Item -LiteralPath (Join-Path $cache $file) -Destination $bin -Force }

& $node desktop/build-icons.mjs
if ($LASTEXITCODE) { throw 'Could not generate icons.' }
if (!$ShellOnly) {
    $env:TICKSPIRE_DESKTOP = '1'
    & $node node_modules/next/dist/bin/next build
    if ($LASTEXITCODE) { throw 'The desktop production build failed.' }
}
& $compiler /nologo /target:winexe /platform:x64 /optimize+ "/out:$exe" /win32manifest:desktop\app.manifest /win32icon:public\tickspire.ico /resource:desktop\.build\splash.png,Tickspire.png /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$bin\Microsoft.Web.WebView2.Core.dll" "/reference:$bin\Microsoft.Web.WebView2.WinForms.dll" desktop\Server.cs desktop\Tickspire.cs
if ($LASTEXITCODE) { throw 'The Windows launcher build failed.' }
Set-Content -LiteralPath (Join-Path $bin 'node.path') -Value $node -Encoding UTF8
Write-Host "Built $exe"

if ($Install) {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($place in @('DesktopDirectory','Programs')) {
        $path = Join-Path ([Environment]::GetFolderPath($place)) 'Tickspire.lnk'
        $shortcut = $shell.CreateShortcut($path)
        $shortcut.TargetPath = $exe
        $shortcut.WorkingDirectory = (Get-Location).Path
        $shortcut.Description = 'Tickspire charting workspace for MetaTrader 5'
        $shortcut.IconLocation = "$exe,0"
        $shortcut.Save()
        Write-Host "Installed $path"
    }
}
