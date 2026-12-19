# Starts the Jonathan hand helper. The C# source is compiled once and cached by content hash.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false
$src = Join-Path $PSScriptRoot 'hand.cs'
$hash = (Get-FileHash $src -Algorithm SHA256).Hash.Substring(0, 16)
$dir = Join-Path $env:LOCALAPPDATA 'Jonathan\hand'
New-Item -ItemType Directory -Force $dir | Out-Null
$dll = Join-Path $dir "hand-$hash.dll"
$refs = @('System.Drawing', 'System.Web.Extensions', 'UIAutomationClient', 'UIAutomationTypes',
          'WindowsBase', 'System.Speech', 'System.Windows.Forms')
if (-not (Test-Path $dll)) {
    $tmp = "$dll.$PID.tmp"
    Add-Type -Path $src -ReferencedAssemblies $refs -OutputAssembly $tmp -OutputType Library
    Move-Item -Force $tmp $dll
}
Add-Type -Path $dll
[JonathanHand]::Run()
