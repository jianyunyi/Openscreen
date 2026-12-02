<p align="center">
  <img src="public/openscreen.png" alt="纸雀 ZhiQue Logo" width="72" />
</p>

<h1 align="center">纸雀 · ZhiQue (Openscreen)</h1>

<p align="center">
  <strong>新一代 AI 驱动屏幕录制与产品演示快剪桌面应用</strong><br />
  <sub>原生 GPU 硬件合成 · 三轨可视化剪辑 · 点阵 AI 导演指令 · 本地离线字幕转写</sub>
</p>

<p align="center">
  <a href="https://github.com/jianyunyi/Openscreen/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-B9E2FA?style=for-the-badge&labelColor=141517" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Electron-Desktop-B9E2FA?style=for-the-badge&labelColor=141517" alt="Electron Desktop" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-ECEFF2?style=for-the-badge&labelColor=141517" alt="Platform" />
  <img src="https://img.shields.io/badge/UI-Dark%20Studio-1C1D20?style=for-the-badge&labelColor=141517" alt="Dark Studio UI" />
</p>

<p align="center">
  <img src="docs/assets/zhique-momo-studio.png" alt="纸雀桌面端暗色工作台实机界面" width="100%" />
</p>

---

## 项目简介

**纸雀（ZhiQue / Openscreen）** 是面向开发者、创作者与产品团队的开源录屏与演示片剪辑工作台：一次录屏即可自动处理口误气口、添加智能聚焦运镜、叠加上镜画中画与双语字幕，并直接导出高帧率 MP4 / GIF 成片。

桌面端采用纯粹的暗色工作室布局体系（`#000000` 纯黑外框、`#141517` 24px 圆角悬浮区、`#B9E2FA` 冰天蓝主强调色与点阵指令输入区），同时支持 **Electron 桌面端全功能模式** 与 **Web 独立预览模式（`NO_ELECTRON=1`）**。

---

## 核心特性

### 1. 原生高清录屏与多轨采集
- **原生采集管线**：Windows（Windows Graphics Capture）、macOS（ScreenCaptureKit）、Linux（PipeWire / ScreenCast）原生低开销捕获屏幕与指定应用窗口。
- **光标轨迹与音频采集**：精准采集鼠标坐标、指针形态与点击动作，支持系统声音、麦克风与摄像头独立音视频流采集。

### 2. 极简暗色工作台与实时视觉样式
- **五区一体工作流**：左侧 `68px` 极简导览栏、顶部工程与工具控制栏、`232px` 画框风格与色彩滤镜面板、中央实时预览画布、`292px` AI 导演与输出预设面板，以及底部全宽三轨时间轴。
- **实时画框与滤镜**：预设 `90s 胶片质感`、`折纸寻景画框`、`3D 通透高光`、`极简无框直出`、`黑白素描聚焦` 等视觉风格，支持搜索过滤并实时调整画框边距、圆角、阴影强度与背景虚化。
- **五种主流画幅与导出预设**：一键切换 `9:16`、`3:4`、`1:1`、`4:3`、`16:9` 比例，联动 `720p` / `1080p` / `4K · 专业版` 分辨率预设。

### 3. 三轨可视化交互时间轴
- **全功能多轨编辑**：涵盖视频缩略图轨、SVG 正弦音轨波形、以及 `Text` / `Effect` / `Filter` 悬浮胶囊轨。
- **直接拖拽与精准剪辑**：支持片段左右拖拽移动、视频入出点手柄裁剪、播放头一键分割（`S`）、跨全轨选中删除（`Delete`）、`180%` 细节缩放视图、标尺书签跳转（`Ctrl+B`）以及完整多步撤销/重做（`Ctrl+Z` / `Ctrl+Shift+Z`）。
- **浏览器本地媒体导入**：无 Electron 桌面壳的浏览器模式下，同样支持直接导入本地视频/音频文件进行实时播放与画框预览，并可一键导出带滤镜与字幕的预览成片帧。

### 4. AI 导演指令、本地字幕与 CLI / MCP
- **AI 导演闭环**：在点阵指令框输入自然语言（如“切换 16:9 横屏并添加聚焦缩放”、“插入文字标注并切换胶片质感”），既可即时联动工作台生效，也可接入多模型对话助手与 Timeline Agent。
- **离线语音转写**：内置 Whisper / ONNX Runtime 本地语音识别能力，生成可逐词编辑删减的时间轴文稿与字幕，无需上传隐私录屏。
- **Headless CLI 与 MCP Server**：支持无头命令行录制与自动剪辑，也可作为 MCP 工具接入各类 AI 编程助手。

### 5. GPU 硬件合成与商业授权体系
- **跨平台 GPU 合成导出**：基于自研 Rust N-API 原生插件（`compositor_view.node`，结合 D3D11 / Metal / Vulkan 与 FFmpeg）实现高质量 MP4 / GIF 渲染与自动 CPU 回退。
- **离线授权验签**：内置基于 Ed25519 公钥验签的离线激活码机制（签发脚本位于 `scripts/generate-license-key.mjs`）。

---

## 技术栈

| 层级 | 技术选型 |
| :--- | :--- |
| **桌面外壳** | Electron + TypeScript + Vite |
| **前端界面** | React 18 + Tailwind CSS + Motion + Radix UI + Zustand |
| **原生渲染引擎** | Rust (`crates/compositor`, `crates/compositor-view-napi`) + WGPU / D3D11 / Metal / Vulkan |
| **音视频与识别** | FFmpeg Shared Libraries + Whisper.cpp + ONNX Runtime + Mediabunny |
| **测试与工程化** | Vitest + Playwright + Biome + Electron Builder |

---

## 目录结构

```text
app/
├── src/
│   ├── components/ai-edition/       # 编辑器外壳、预览、导出对话框、属性检查器
│   │   ├── momo/                    # MOMO 暗色工作台六大核心 UI 组件与交互逻辑
│   │   └── v4/                      # 媒体库 MediaStage、录制台 RecStage 与浮层检查器
│   ├── lib/                         # 文档模型、时间轴算法、状态存储与商业化验签
│   └── assets/                      # 品牌标识与本地工作台视觉资产
├── electron/                        # Electron 主进程、IPC 桥接、AI Agent 与原生录屏调用
├── crates/                          # Rust 高性能 GPU 视频合成器与 N-API 绑定
├── scripts/                         # 图标生成、原生二进制拉取、许可证与签名工具
└── tests/                           # Playwright E2E 与集成测试
```

---

## 快速开始

### 环境要求
- **Node.js**：`22.22.1`（或兼容的 LTS 22+ 版本）与 `npm 10+`
- **系统依赖**：Windows 10 1903+ / Windows 11、macOS 13+ 或支持 PipeWire 的 Linux

### 1. 安装依赖

```bash
npm install
```

### 2. 启动开发环境

```bash
# 启动完整 Electron + Vite 桌面应用
npm run dev
```

如仅需在浏览器中快速预览并调试编辑器 UI（不启动 Electron）：

```powershell
# PowerShell
$env:NO_ELECTRON = "1"
npx vite --port 5175 --host 127.0.0.1 --strictPort
```

### 3. 运行类型检查与测试

```bash
npx tsc --noEmit
npx vitest run
```

### 4. 构建与 Windows 安装包打包

```bash
# 生成品牌图标、许可证并执行 Windows x64 安装包打包（输出至 release/2.2.2/）
npm run build:win
```

或使用便捷脚本：

```powershell
.\build-v1-installer.ps1
```

---

## 致谢与许可

- 本项目基于优秀的开源项目 [getopenscreen/openscreen](https://github.com/getopenscreen/openscreen) 进行深度中文品牌定制、商业化扩展与工作台交互升级。
- 工作台暗色卡片结构与交互视觉参考 [jianyunyi/momo-web-app](https://github.com/jianyunyi/momo-web-app)。
- 遵循 [MIT License](./LICENSE) 开源许可协议，第三方依赖版权说明见 [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md)。

---

## 支持作者

欢迎通过爱发电支持纸雀的开发：[爱发电主页](https://ifdian.net/a/jianyunyi)
