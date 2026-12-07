# Stripe 收款接入

纸雀通过 Stripe Checkout（托管收银台）收取一次性授权费用，支付成功后由 Worker 签发 ZQ1 授权码。卡片信息不经过纸雀的服务器。

## 售卖方式

| 方案 | 价格 | 授权期限 | 授权码套餐 |
| --- | --- | --- | --- |
| monthly | ¥12 | 30 天 | pro |
| yearly | ¥69 | 365 天 | pro |
| lifetime | ¥99 | 永久 | lifetime |

不提供自动续费订阅。到期后再次购买即可。

价格不写死在 Stripe 后台：Worker 按 `STRIPE_AMOUNT_*` 的金额（单位：分）自动创建 Price，并用 `lookup_key`（`zhique-<plan>-<currency>-v1`）缓存到 KV。改价只需要改环境变量并删掉对应的 `stripe_price:*` KV 键，或换一个新的 lookup key 版本。

## 一、准备 Stripe

1. 确认账户所在国家/地区支持 CNY 收款（中国大陆主体无法直接开通 Stripe）。
2. 在 Stripe 后台 **Developers → API keys** 取 **Secret key**。
3. 在 **Developers → Webhooks** 添加端点：
   - URL：`https://zhique.us.ci/api/webhook/stripe`
   - 事件：`checkout.session.completed`、`checkout.session.async_payment_succeeded`、`charge.refunded`
   - 保存后取 **Signing secret**（`whsec_...`）。

## 二、配置 Worker

```bash
cd cloud
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler deploy
```

`wrangler.jsonc` 里已有的非敏感配置：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `STRIPE_CURRENCY` | `cny` | 展示币种；账户不支持时改成 `usd` |
| `STRIPE_AMOUNT_MONTHLY` | `1200` | 分 |
| `STRIPE_AMOUNT_YEARLY` | `6900` | 分 |
| `STRIPE_AMOUNT_LIFETIME` | `9900` | 分 |
| `STRIPE_PRODUCT_NAME` | 纸雀 ZhiQue Pro | 自动创建的商品名 |
| `PUBLIC_BASE_URL` | `https://zhique.us.ci` | 支付成功/取消后的跳转域名 |

未配置 `STRIPE_SECRET_KEY` 时：

- `/api/stripe/*` 返回 503；
- `/api/checkout/config` 回退到爱发电链接（`PRO_CHECKOUT_URL` / `LIFETIME_CHECKOUT_URL`），官网不会出现死按钮。

## 三、接口

| 接口 | 作用 |
| --- | --- |
| `POST /api/stripe/checkout` | 创建 Checkout Session，返回 `{ url }`；带 `?redirect=1` 时直接 303 |
| `POST /api/webhook/stripe` | 校验 Stripe 签名；支付成功发码，全额退款吊销 |
| `GET /api/stripe/session?id=cs_...` | 已付款会话换回授权码（成功页使用） |
| `GET /api/checkout/config` | 官网读取购买入口与价格 |

发码复用 `issueOrReuseOrderLicense`：`orderId` 就是 Stripe Checkout Session ID，重复回调不会产生第二个授权码。退款事件通过 `_licenses/stripe-pi/<payment_intent>.json` 找到对应订单并吊销。

## 四、测试

### 本地

```bash
cd cloud
npx wrangler dev
# 另一个终端
stripe listen --forward-to http://localhost:8787/api/webhook/stripe
```

`stripe listen` 会打印一个测试用 `whsec_...`，把它作为本地 `STRIPE_WEBHOOK_SECRET`。本地用 `cloud/.dev.vars`（已 gitignore）而不是 `wrangler secret`：

```
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
PUBLIC_BASE_URL=http://localhost:8787
```

打开 `http://localhost:8787/checkout.html`，用测试卡 `4242 4242 4242 4242` 付款。

### 检查清单

1. 成功页显示授权码；同一 `session_id` 刷新不会换码。
2. 授权码能在客户端激活，`/api/license/verify` 返回 `active`。
3. 同一事件重复投递（Stripe 后台 Resend）不新增授权码。
4. 后台全额退款后，`/api/license/verify` 返回 `revoked`。
5. 部分退款不吊销（`charge.refunded` 只在全额退款时为 `true`）。
6. 未配置密钥时 `/api/stripe/checkout` 返回 503，`/api/checkout/config` 回退爱发电。

## 五、安全说明

- 只信任带有效 `Stripe-Signature` 的 webhook；签名校验使用 HMAC-SHA256、常量时间比较，时间戳容差 300 秒。
- 套餐来自创建 Session 时写入的 `metadata.plan`，不根据金额推断。
- 成功页只接受已支付（`payment_status=paid`）的会话，并对 IP 限流；`cs_...` 会话号不可猜测。
- 退款吊销失败会返回 500，让 Stripe 重试；发码与吊销都是幂等的。
- 密钥只放 Worker secret，不写进仓库或客户端。
