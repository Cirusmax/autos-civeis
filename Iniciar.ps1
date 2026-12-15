$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$address = 'http://localhost:3070'
try {
  $existing = Invoke-WebRequest -Uri 'http://127.0.0.1:3070' -UseBasicParsing -TimeoutSec 4
} catch {
  $existing = $null
}
if ($existing -and $existing.Content -match '<title>Autos C') {
  Write-Host "O Autos Civeis ja esta aberto em $address"
  return
}

$node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $node) {
  $runtime = Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1
  if ($runtime) {
    $bundledNode = Join-Path $runtime.InstallLocation 'dependencies\node\bin\node.exe'
    if (Test-Path -LiteralPath $bundledNode) { $node = $bundledNode }
  }
}
if (-not $node) { throw 'Node.js 24 ou posterior precisa estar instalado para iniciar o Autos Civeis.' }

if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'node_modules'))) {
  pnpm install
  if ($LASTEXITCODE -ne 0) { throw 'Falha ao instalar as dependencias.' }
}
Write-Host "Abra $address no navegador. Ctrl+C encerra o simulador."
& $node src/server.mjs
exit $LASTEXITCODE
