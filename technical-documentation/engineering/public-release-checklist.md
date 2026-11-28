# 公网正式发布就绪清单（Public Release Checklist）

本文档记录「纸雀（ZhiQue）」从内测预览推进至公网正式商业分发（GA）的验证清单、门禁脚本与运维发布步骤。

## 1. 本地预发布门禁检查

在提交发布前，应在仓库根目录执行以下命令并通过全部门禁：

```bash
npm run lint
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

[electron-builder.json5](../../electron-builder.json5) 已在 `win` 段配置 SHA-256 签名与 RFC 3161 时间戳策略；打包时只需注入环境变量即可自动完成 Authenticode 签名：

- `CSC_LINK`：`.pfx` 证书路径或 Base64 内容（或 `WIN_CSC_LINK`）
- `CSC_KEY_PASSWORD`：证书私钥密码（或 `WIN_CSC_KEY_PASSWORD`）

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

## 5. 激活 GitHub Actions CI 工作流

由于仅含普通仓库写权限的经典 PAT 不允许推送 `.github/workflows/`，仓库当前将可运行的 CI / Release 模板保存在 `docs/ci-workflows/` 下（[工程文档参考](./ci-workflows.md)）：

- `docs/ci-workflows/ci.yml`
- `docs/ci-workflows/build.yml`

使用具备 `workflow` scope 的 GitHub PAT 或通过 GitHub Web UI 上传同步后即可自动触发 CI 与 Tag 发版流水线：

```bash
mkdir -p .github/workflows
cp docs/ci-workflows/ci.yml .github/workflows/ci.yml
cp docs/ci-workflows/build.yml .github/workflows/build.yml
```
