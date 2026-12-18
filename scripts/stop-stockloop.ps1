param([ValidateRange(1,65535)][int]$Port = 5173)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vite = Join-Path $root 'node_modules\vite\bin\vite.js'
$npmVite = Join-Path $root 'node_modules\.bin\..\vite\bin\vite.js'
$normalizedVite = $vite.Replace('\','/')
$normalizedNpmVite = $npmVite.Replace('\','/')

try {
  $listener = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object {
    $_.LocalPort -eq $Port -and $_.LocalAddress -eq '127.0.0.1'
  } | Select-Object -ExpandProperty OwningProcess -Unique)
  if ($listener.Count -eq 0) {
    $active = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($active | Where-Object Port -eq $Port) {
      Write-Host "Port $Port is in use by another listener. Nothing was stopped."
      exit 1
    }
    Write-Host 'StockLoop is already stopped.'
    exit 0
  }
  if ($listener.Count -ne 1) { throw 'More than one process matches. Nothing was stopped.' }
  $idToStop = $listener[0]
  $info = Get-CimInstance Win32_Process -Filter "ProcessId=$idToStop"
  $line = ([string]$info.CommandLine).Replace('\','/')
  $pathPattern = '(?i)(?:^|[\s"])(' + [regex]::Escape($normalizedVite) + '|' + [regex]::Escape($normalizedNpmVite) + ')(?="|\s|$)'
  if ($info.Name -ne 'node.exe' -or $line -notmatch $pathPattern) {
    Write-Host "Port $Port is in use by an unrecognized process. Nothing was stopped."
    exit 1
  }
  $proc = Get-Process -Id $idToStop
  Stop-Process -InputObject $proc -ErrorAction Stop
  if (!$proc.WaitForExit(4000)) { throw 'StockLoop has not stopped yet.' }
  Write-Host 'StockLoop stopped.'
  exit 0
} catch {
  Write-Host ('Could not stop StockLoop: ' + $_.Exception.Message)
  exit 1
}
