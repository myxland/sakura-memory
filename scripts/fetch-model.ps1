# 拉取本地向量模型（V 通道）
#
# 为什么需要这个脚本：`models/` 被 .gitignore 挡住（~120 MB 权重不进 git），
# 所以干净克隆后 V 通道会退化（"开着但无命中"）。跑一次本脚本即可启用。
#
# 用法：
#   pwsh -File scripts/fetch-model.ps1              # 默认从 hf-mirror 拉 ONNX 量化版（24 MB）
#   pwsh -File scripts/fetch-model.ps1 -Full        # 同时拉 safetensors 原版（96 MB，备用）
#   pwsh -File scripts/fetch-model.ps1 -Endpoint https://huggingface.co
param(
  [string]$Endpoint = 'https://hf-mirror.com',
  [switch]$Full
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$repoRoot = Split-Path -Parent $PSScriptRoot
$onnxDir  = Join-Path $repoRoot 'models\bge-small-zh-onnx'
$fullDir  = Join-Path $repoRoot 'models\bge-small-zh-v1.5'

function Fetch-File([string]$url, [string]$out, [int]$retries = 4) {
  $dir = Split-Path -Parent $out
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  for ($i = 1; $i -le $retries; $i++) {
    try {
      Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing -TimeoutSec 600
      $len = (Get-Item $out).Length
      if ($len -gt 0) { Write-Host ("  OK   {0,-34} {1,10:N0} B" -f (Split-Path -Leaf $out), $len); return $true }
      throw "下载为空"
    } catch {
      if ($i -eq $retries) { Write-Warning ("  FAIL {0} —— {1}" -f (Split-Path -Leaf $out), ($_.Exception.Message -replace "`n", ' ')); return $false }
      Start-Sleep -Seconds (3 * $i)   # 退避：hf-mirror 会返回 429
    }
  }
}

Write-Host "== ONNX 量化版（V 通道运行所需）→ $onnxDir"
$onnxFiles = @('config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','onnx/model_quantized.onnx')
$ok = 0
foreach ($f in $onnxFiles) {
  if (Fetch-File "$Endpoint/Xenova/bge-small-zh-v1.5/resolve/main/$f" (Join-Path $onnxDir $f)) { $ok++ }
}
Write-Host ("ONNX: {0}/{1} 个文件就绪" -f $ok, $onnxFiles.Count)

if ($Full) {
  Write-Host "== safetensors 原版（备用）→ $fullDir"
  $fullFiles = @('config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','vocab.txt','modules.json','sentence_bert_config.json','1_Pooling/config.json','model.safetensors')
  $ok2 = 0
  foreach ($f in $fullFiles) {
    if (Fetch-File "$Endpoint/BAAI/bge-small-zh-v1.5/resolve/main/$f" (Join-Path $fullDir $f)) { $ok2++ }
  }
  Write-Host ("safetensors: {0}/{1} 个文件就绪" -f $ok2, $fullFiles.Count)
}

Write-Host ''
Write-Host '自检：'
node -e "import('./core/embedding.js').then(m=>{const s=m.localModelStatus();console.log('  localModelStatus =', JSON.stringify(s))})"
Write-Host ''
Write-Host '启用 V 通道的两步（宿主侧）：'
Write-Host '  1) queryVector = await (await import("./core/embedding.js")).embedText(query)'
Write-Host '  2) saveEmbeddings(db, [{memoryId, vec}], "bge-small-zh-v1.5") 预计算候选向量'
Write-Host '  然后 assembleContext({ ..., queryVector }) 即可让 V 参与融合。'
