# 拓云商城 · 子商户 API 对接指南

## 固定收款码与金额付款 · 0.0.20

[下载接口示例 ZIP](https://github.com/eraling-cmd/Tuoyun-API-Docs/archive/refs/heads/main.zip) · [快速开始](#快速开始) · [签名与请求格式](#签名与请求格式)

需主商户启用对应入口，并在支持 0.0.20 的小程序前端使用。仅限同一公司内部业务，主商户统一收款。固定码可多次使用，每次打开是一次新的付款会话。每笔订单独立，业务编号不是支付凭证。

### 签发长期入口
主商户在门店 → 金额收款设置单笔限额和收款方式，再到固定收款码按子商户编号分别启用 A、B 或 C。子商户须启用且有本店查单权限。正式状态才允许签发入口，默认测试域名不能当作生产地址。使用原签名、时间戳及 event 封装。POST /branch/create 的内层 JSON 如下，无需提前创建订单或指定金额。

|入口|请求示例|客户页面|
|---|---|---|
|A 通用码| `{"mode":"fixed","entry":"A"}` | 只填金额 |
|B 自填编号| `{"mode":"fixed","entry":"B"}` | 填写业务编号和金额 |
|C 专属链接| `{"mode":"fixed","entry":"C","businessRef":"MEM_123"}` | 只填金额，编号由服务端绑定 |

返回 entry、payUrl。A、B 各有一个固定入口。C 以业务编号区分，同一编号重复请求返回同一入口。链接不要再拼接业务参数。编号限 1–48 位英文字母、数字、下划线和短横线。使用内部代号，禁止使用姓名、手机号或其他个人资料。B 是用户自报，需要人工或业务系统核对，C 的链接可以转发，不能用于认证付款人身份。若只允许同一业务付款一次，请用原来的一次性订单接口。

```js
const branch = require('./branch-client.cjs')
async function customerLink(reference) {
  const r = await branch.fixed('C', reference)
  if (r.error) throw Error(r.error)
  return r.payUrl
}
// A 和 B 分别调用 branch.fixed('A')、branch.fixed('B')
```

### 固定码查单与通知
客户确认后才产生订单，externalOrder 由商户服务端生成，FC_ 加 32 位小写十六进制字符为保留格式。不要把 businessRef 当唯一订单号。POST /branch/status 内层传 `{"mode":"fixed","offset":0}` 或使用 `await branch.fixedOrders(0)`。返回 orders 和 more，每页 20 条，按创建时间降序，offset 每页增加 20，最大 10000。轮询时每次从首页开始，按 order 去重。单笔查询沿用 `await branch(externalOrder)`。所有金额单位为元，两位小数字符串。

固定码订单在查单和已启用的支付通知中增加 entry 和 businessRef，A 的编号为空。回调仍须按原始正文验签，按 event 去重。核对业务编号、双方订单号、状态与金额后再履约。未启用回调时必须主动查询。只以已核实的 PAID 或 DONE 认定已付。链接本身不表示付款成功。


停用或重置会使该入口下全部旧链接失效。重置 C 也会废止此前所有关联编号的链接。回调须单独开通，未开通时请主动查单。

## 一次性金额收款 · 指定金额或由客户填写

**子商户可以指定金额，也可以让客户打开链接后填写金额。** 两种方式都调用 `POST /branch/create`。请先让主商户在「门店 → 金额收款 → 子商户 API」输入你的编号、读取设置，开启相应方式并保存单笔限额。客户使用的小程序也须支持金额收款。

> 请先运行 `node self-test.cjs` 离线自测。正式环境调用制单接口会生成真实收款链接。测试模式子商户不能生成金额收款链接。

### 例一 · 指定 99 元

适用于实际单价为 1 元的商品。客户确认的是 **1 笔订单，99 件，合计 99.00 元**。

```json
{"externalOrder":"DEMO_001","mode":"unit","amount":"99.00"}
```

### 例二 · 客户填写金额

省略 `amount` 字段。客户打开 `payUrl`，填写金额并确认明细后进入收银台。

```json
{"externalOrder":"DEMO_002","mode":"unit"}
```

以上是**签名用的内层正文**。支付宝云网关须按下文「签名与请求格式」封装成 `event` 请求。金额模式不能同时传 `items`，原有商品开单接口保持兼容。

| mode | 用途 | 规则 |
|---|---|---|
| `unit` | 1 元商品，金额换算成数量 | 1–9999 件，只收整数元，99.50 元会被拒绝 |
| `direct` | 按实际业务金额收款 | 必填 `subject`，例如「设计服务费」，最多 40 个字符 |
| `match` | 按目录价格匹配商品 | 支持同一商品整数件，或两种不同商品各一件。无匹配时不能付款 |

三种方式均可省略金额。指定时 `amount` 使用元字符串，最多两位小数，且须符合主商户设置的单笔范围。每笔业务使用唯一的 `externalOrder`，重试时保持单号、方式和参数不变。

### Node.js 调用与查单

[下载完整示例](https://github.com/eraling-cmd/Tuoyun-API-Docs/archive/refs/heads/main.zip) · [请求客户端](branch-client.cjs)

```js
const branch = require('./branch-client.cjs')

// 在服务端调用。传入 "99.00" 指定金额，省略 amount 则由客户填写。
async function createUnitOrder(externalOrder, amount) {
  const result = await branch.amount(externalOrder, 'unit', amount)
  if (result.error || !result.payUrl) throw new Error(result.error || result.status)
  return result // 保存订单映射，链接只展示给对应客户
}
```

首次制单返回 `INPUT`（待客户确认）、`order`、`externalOrder`、`expires`、`total` 和 `payUrl`。客户自行填写时，初始 `total` 为 `null`。**收到链接或返回 INPUT 都不代表已付款。**

客户确认后订单号不变。调用 `await branch(externalOrder)` 查询实际金额和状态。核对订单映射、业务金额及 `PAID` 或 `DONE` 状态后再履约。若回调到达时本地尚无确定金额，请先主动查单，使用独立核对后的金额验签并去重。

## 接入范围

适用版本 0.0.20。商户统一收款，子商户通过服务端制单、查询自己的订单，并可接收支付通知。这里的子商户指同一公司内部业务单元。

**初次对接请先离线自测，再做空单查询。** 测试域名和示例订单号都不保证交易隔离。确认商户授权及环境前，请勿调用制单和退款接口。

## 快速开始

1. [下载示例 ZIP](https://github.com/eraling-cmd/Tuoyun-API-Docs/archive/refs/heads/main.zip)，解压后进入项目目录。使用 Node.js 22 或 24，无需安装依赖。
2. 运行 `node self-test.cjs`。这一步不会联网，验证请求签名、回调验签及异常响应。
3. 向商户索取网关根地址、子商户编号、允许的商品编号及权限。密钥单独安全交付。按 [环境变量模板](branch.env.example) 配置服务端，模板不会自动加载。
4. 配置好后运行 `node check-status.cjs`。它只查询随机单号，预期收到 `MISSING`，不会创建订单。通过后再与商户约定受控测试。
5. 子商户若需回调，请将完整 HTTPS 接收地址私下交给商户核准，使用标准 443 端口，不含凭据、查询参数、片段或跳转。**商户确认回调启用前，请主动查单。**

| 服务端变量 | 说明 |
|---|---|
| `BRANCH_ORIGIN` | 商户提供的 HTTPS 根地址，不带路径 |
| `BRANCH_TRANSPORT` | 支付宝云使用 `event` |
| `BRANCH_ID` | 商户分配的子商户编号 |
| `BRANCH_SECRET` | 子商户独立密钥，按原始 UTF-8 文本使用 |

请勿把密钥放入小程序、前端、仓库或日志。不要在公开 Issue 中粘贴请求全文、签名、支付链接、真实订单号或客户资料。

## 签名与请求格式

所有请求均为 HTTPS POST，Content-Type 为 application/json，UTF-8 无 BOM。正文只序列化一次。签名字段如下。支付宝云网关使用 BRANCH_TRANSPORT=event，在实际 POST 正文中传以下对象。body 是内层原始 JSON 字符串，签名按它计算，不能改用外层正文计算。仅把签名放入 HTTP 头会失败。
```js
JSON.stringify({httpMethod:'POST', path, headers:{'x-branch-id':id,'x-timestamp':ts,'x-signature':sig}, body})
```
若商户另行提供直连网关，按其要求选择 direct 格式。

|字段|格式|
|---|---|
|x-branch-id|子商户编号，1–40 位小写字母、数字、下划线或短横线|
|x-timestamp|Unix 秒，十位数字，服务器时间差不超过 300 秒|
|x-signature|HMAC-SHA256，64 位小写十六进制|

签名原文为 [子商户编号, 接口路径, 时间戳, 原始正文] 用单个 LF 连接，结尾不追加换行。密钥使用原始文本的 UTF-8 字节。路径以 / 开头，不包含域名或查询串。参考 [请求客户端](branch-client.cjs)。

## 接口与返回值
externalOrder 是子商户自己的唯一订单号，1–64 位英文字母、数字、下划线或短横线，不得包含客户信息。示例商品编号仅供说明。

|接口路径|JSON 正文示例|说明|
|---|---|---|
|/branch/create|{"externalOrder":"TEST_001","items":[{"id":0,"q":1}]}|1–20 项，id 为商户商品整数编号，不重复。数量 q 大于 0 且不超过 9999，最多两位小数，整件商品仅整数。商户核价，不传单价、收款账号或回调地址|
|/branch/status|{"externalOrder":"TEST_001"}|需要查单权限，查询当前子商户的订单状态|
|/branch/refund|{"externalOrder":"TEST_001"}|可选，需查单及申请权限，限符合条件的已付或已完成订单。返回 refund=pending 仅代表申请待审核，不能据此认定已退款|

创建和查询返回 externalOrder、order（商户订单号）、total（元，两位小数字符串）、status、expires（Unix 毫秒）。创建在可支付时另返回 payUrl，默认有效期一小时。仅向对应客户展示链接，不记录或公开。超时用同一单号、相同明细及顺序重试，禁止因超时换号重复创建。

OPEN 待付，CREATING 创建中，WAIT 待确认，PAID 已付，DONE 已完成，CLOSED 已关闭，EXPIRED 已过期，CANCELLED 已取消。仅 PAID 或 DONE 作为已付状态，需核对金额和订单映射。HTTP 200 也应检查 error，MISSING 表示本子商户无此单，INACTIVE 表示订单当前不可用。HTTP 400 failure 请检查子商户状态、权限、时间、签名及参数。禁止仅凭前端跳转认定已支付。

## 支付成功回调
商户向已核准的子商户地址发送 HTTPS POST，签名字段在 HTTP 请求头中。回调正文直接为 JSON，不套用制单请求的 event 外层。示例数据均为虚构。

```json
{"event":"paid-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","externalOrder":"TEST_001","order":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","total":"1.50","paidAt":1767225600000,"status":"PAID"}
```

签名第二段固定为 paid，原文为 [子商户编号, "paid", 时间戳, 原始正文] 按 LF 连接。paidAt 为商户确认时间（Unix 毫秒），不保证等于实际扣款时间。示例见 self-test.cjs。

使用 [验签工具](verify-paid.cjs) 验证，传入小写头名和未经 JSON 解析的正文 Buffer。核对本地子商户、externalOrder、order 和金额。按 event 建唯一键，在同一事务中记录事件和订单状态，成功落库后 5 秒内返回 HTTP 2xx。已处理的同一事件再次返回 2xx，不得重复发货。验签失败拒绝处理。失败约 1、5、30、120 分钟后重试，实际受调度频率影响，累计 5 次失败请人工对账。

## 查单代码示例

以下函数只查询订单。收到成功响应后，仍须核对子商户、商户订单号和金额，按订单幂等处理。

```js
const branch = require('./branch-client.cjs')
async function query(externalOrder) {
  const result = await branch(externalOrder)
  if (result.error) throw new Error(result.error)
  return result
}
```

## 联调验收
先验证签名和错误签名，再由商户确认测试网关与调度器可用。仅用隔离环境的模拟订单核对同单重试、金额不符、子商户之间订单隔离、重复回调不重复履约、首次返回 500 后重试成功。退款申请默认跳过。反馈只提供测试单号、时间、HTTP 状态及脱敏错误，勿发送签名、密钥、支付链接或客户资料。
