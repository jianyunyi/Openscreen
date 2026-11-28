# 公网正式发布就绪清单（Public Release Checklist）

本文档记录「纸雀（ZhiQue）」从内测预览推进至公网正式商业分发（GA）的验证清单、门禁脚本与运维发布步骤。

## 1. 本地预发布门禁检查

在提交发布前，应在仓库根目录执行以下命令并通过全部门禁：

```bash
npx biome check --formatter-enabled=false src electron scripts tests
npx tsc --noEmit
npx tsc -p tsconfig.test.json --noEmit
npm run i18n:check
npm run docs:check
npm test
```

## 2. 真机音视频采集与原生导出 E2E 验证

Windows 环境下使用内置诊断与 Playwright Electron 端到端测试验证物理机管线：

```bash
node scripts/diagnostic-tool/diagnostic.mjs --duration 3
npx playwright test tests/e2e/windows-native-checklist.spec.ts
npx playwright test tests/e2e/gif-export.spec.ts
```

## 3. Windows 代码签名与打包校验

[electron-builder.json5](../../electron-builder.json5) 已在 `win.signtoolOptions` 段配置 SHA-256 签名与 RFC 3161 时间戳策略；打包时只需注入环境变量即可自动完成 Authenticode 签名：

- `CSC_LINK`：`.pfx` 证书路径或 Base64 内容（或仓库 Secret `WIN_CSC_LINK`）
- `CSC_KEY_PASSWORD`：证书私钥密码（或仓库 Secret `WIN_CSC_KEY_PASSWORD`）

打包完成后执行门禁校验：

```bash
# 本地校验（允许未签名并输出告警）
npm run release:verify

# 正式公网 GA 校验（强制要求签名有效 + 校验线上服务与更新源同步情况）
node scripts/verify-release-readiness.mjs --require-signed --check-remote
```

## 4. 自动更新静态源（`https://zhique.us.ci/releases`）同步

1. 运行 `npm run release:stage-feed`，将在 `release/<version>/feed/` 下自动生成校验通过的 `latest.yml`、`.exe` 安装包、`.blockmap` 差分块索引及 `upload-manifest.json`。
2. 每次正式发版需按 `upload-manifest.json` 将上述 3 个文件同步覆盖至 `zhique-releases` R2 存储桶根目录（Worker 路由 `/releases/*` 直接读取桶根目录键名），确保客户端 `electron-updater` 的版本与 SHA-512 校验严格一致。

## 5. GitHub Actions CI / 发布工作流

仓库已启用 [ci.yml](../../.github/workflows/ci.yml) 与 [build.yml](../../.github/workflows/build.yml)（详见 [工程工作流说明](./ci-workflows.md)）：

- **Push / PR 到 `main`**：自动运行 Lint、主工程与测试工程双 `tsc`、i18n/文档审计、全量 Vitest（含 `.github/scripts/` 工作流规范单测）以及 Windows / macOS（arm64 & Intel）Rust 合成器编译检查。
- **Tag `v*` 或手动触发 `workflow_dispatch`**：构建 Windows x64 NSIS 安装包、执行发布就绪门禁与 Feed 归集并发布 GitHub Release（配置 `WIN_CSC_LINK` Secret 后自动签名）。
