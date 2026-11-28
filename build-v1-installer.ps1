$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host ">>> 1/4 生成「纸雀 · 折纸寻景」全尺寸 PNG/ICO 系统图标与磁贴..." -ForegroundColor Cyan
node scripts/generate-brand-icons.mjs
node scripts/generate-appx-assets.mjs

Write-Host ">>> 2/4 生成第三方开源许可证合规文件..." -ForegroundColor Cyan
npm run licenses:generate

Write-Host ">>> 3/4 编译 TypeScript 与 Vite 生产包..." -ForegroundColor Cyan
npx tsc
npx vite build

Write-Host ">>> 4/4 构建 Windows NSIS 安装包与绿色免安装版..." -ForegroundColor Cyan
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
npx electron-builder --win --config.npmRebuild=false --config.electronDist=node_modules/electron/dist --publish never

Write-Host ">>> 打包完成！产物目录：$PSScriptRoot\release\2.2.2\" -ForegroundColor Green
