# 拓云商城 · 子商户指定金额下单

本接入流程仅使用指定金额下单。子商户服务端确定金额，客户打开支付链接确认付款。主商户统一收款，仅限同一公司内部业务。

## 下单

主商户需在「门店 → 金额收款 → 子商户 API」读取对应编号，开启指定金额方式并保存单笔限额。测试模式子商户无法生成金额收款链接。默认域名不保证交易隔离。

```js
const branch = require('./branch-client.cjs')
async function createOrder(externalOrder, amount, subject) {
  const result = await branch.createDirect(externalOrder, amount, subject)
  if (result.error) throw new Error(result.error)
  return result
}
```

- `externalOrder` 为唯一业务单号，1–64 位英文字母、数字、下划线或短横线，避开 FC_ 加 32 位小写十六进制字符的保留格式。
- `amount` 必填，单位元，使用正数字符串，最多两位小数，须符合商户限额。
- `subject` 必填，真实收款事由，最多 40 字。SDK 自动设置 `mode: "direct"`。无需商品编号或数量。
- 仅在核对订单号和金额后展示支付链接。签名与封装见下文。

## 快速开始

1. [下载示例 ZIP](https://github.com/eraling-cmd/Tuoyun-API-Docs/archive/refs/heads/main.zip)，解压后进入项目目录。使用 Node.js 22 或 24，无需安装依赖。
2. 运行 `node self-test.cjs`。这一步不会联网，验证请求签名、回调验签及异常响应。
3. 向商户索取网关根地址、子商户编号、指定金额权限及单笔限额。密钥单独安全交付。按 [环境变量模板](branch.env.example) 配置服务端，模板不会自动加载。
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
业务字段 mode=direct 与传输配置不同。支付宝云仍使用 BRANCH_TRANSPORT=event。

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
|/branch/create|`{"externalOrder":"TEST_001","mode":"direct","amount":"10.00","subject":"设计服务费"}`|指定金额，事由请替换为真实业务内容|
|/branch/status|{"externalOrder":"TEST_001"}|需要查单权限，查询当前子商户的订单状态|

创建和查询返回 externalOrder、order（商户订单号）、total（元，两位小数字符串）、status、expires（Unix 毫秒）。创建在可支付时另返回 payUrl，默认有效期一小时。仅向对应客户展示链接，不记录或公开。超时先查单，确认未创建后保持原单号、金额、事由重试，禁止因超时换号重复创建。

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
