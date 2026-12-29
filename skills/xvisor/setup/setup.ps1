# Lucky's one-run setup for Windows 10/11 (64-bit). Same commands as setup.sh:
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1 check | start | status | install | test | remove
# This file only brings uv, checked against its fingerprint; setup.py does the rest. No administrator rights, no password.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$UvVersion = "0.14.0"
$UvSum = "4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f"
$Lucky = if ($env:LUCKY_HOME) { $env:LUCKY_HOME } else { Join-Path $HOME ".lucky" }
$Uv = Join-Path $Lucky "bin\uv.exe"
if (-not $Rest) { $Rest = @("check") }

if (-not (Test-Path -LiteralPath $Uv)) {
  switch ($Rest[0]) {
    "check" {
      $free = [math]::Floor((Get-PSDrive ($HOME.Substring(0, 1))).Free / 1e9)
      Write-Output "เครื่อง: Windows $([Environment]::OSVersion.Version) · $env:PROCESSOR_ARCHITECTURE"
      Write-Output "ที่ว่างในเครื่อง: $free GB (ต้องว่างอย่างน้อย 12 GB)"
      Write-Output "ยังไม่เคยติดตั้งชุดตัดคลิปของลัคกี้ในเครื่องนี้"
      exit 0
    }
    "status" { Write-Output "ยังไม่เคยติดตั้ง"; exit 1 }
    "remove" { Write-Output "ไม่มีอะไรให้ลบ"; exit 0 }
  }
  New-Item -ItemType Directory -Force (Join-Path $Lucky "bin") | Out-Null
  New-Item -ItemType File -Force (Join-Path $Lucky ".lucky") | Out-Null
  $T = Join-Path ([IO.Path]::GetTempPath()) ("lucky-" + [guid]::NewGuid())
  New-Item -ItemType Directory $T | Out-Null
  try {
    $zip = Join-Path $T "uv.zip"
    Invoke-WebRequest -UseBasicParsing "https://github.com/astral-sh/uv/releases/download/$UvVersion/uv-x86_64-pc-windows-msvc.zip" -OutFile $zip
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower() -ne $UvSum) { throw "ไฟล์ uv ไม่ตรงลายนิ้วมือ ไม่ติดตั้ง" }
    Expand-Archive -LiteralPath $zip -DestinationPath $T -Force
    Move-Item -LiteralPath (Join-Path $T "uv.exe") -Destination $Uv -Force
  } finally { Remove-Item -LiteralPath $T -Recurse -Force }
}
& $Uv run --quiet --no-project --no-config --python 3.12 (Join-Path $PSScriptRoot "setup.py") @Rest
exit $LASTEXITCODE
