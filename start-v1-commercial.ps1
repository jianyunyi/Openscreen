# Windows 商用录屏快剪桌面端 v1 一键启动脚本
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# 如需预置自定义 AI 网关密钥，请在终端提前设置 $env:OPENSCREEN_CN_API_KEY
if (-not $env:OPENSCREEN_CN_API_KEY) {
	Write-Host "[提示] 未检测到 OPENSCREEN_CN_API_KEY，可在启动后于设置面板填写 API Key。" -ForegroundColor Yellow
}
if (-not $env:OPENSCREEN_HF_MIRROR) {
	$env:OPENSCREEN_HF_MIRROR = "https://hf-mirror.com"
}
$env:NO_PROXY = "localhost,127.0.0.1,::1"
if (-not $env:OPENSCREEN_START_IN_EDITOR) {
	$env:OPENSCREEN_START_IN_EDITOR = "1"
}

Write-Host ">>> 正在启动「纸雀」Windows 商用录屏快剪桌面端 v1..." -ForegroundColor Cyan
npm run dev
