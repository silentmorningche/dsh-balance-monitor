# Balance Monitor for DeepSeek Harness

[English](README.en.md) | 中文

在 DeepSeek Harness 里随时看清每个模型账户还剩多少额度，不用离开对话。

会话标题栏有一个小徽标，显示**当前会话所用模型**对应提供方的账户余额——在输入框切换模型，徽标跟着换。点开可以看到你配置过的全部提供方，各自显示余额或占位符；点提供方名称可以直接打开它的控制台。

## 功能

- **跟随当前模型**：徽标读的是当前模型背后的提供方，切换模型即切换数字。不做跨提供方替代——当前提供方没有读数时显示 `-`。
- **配置即显示**：在 **设置 → 模型** 里新加的提供方会立即出现在面板中，哪怕还没有余额规则。
- **只报能证明的数字**：读到值就显示金额，读不到就显示 `-`，鼠标悬停能看到原因。**请求失败绝不会变成 0 余额**。
- **保留上一次有效读数**：网络临时失败时标记为"过期"而不是清空。
- **内置诊断**：对"先鉴权后路由"的网关，一键用你已存的密钥试候选路径并回报状态码，密钥不外泄。
- **密钥只留在主机**：余额请求在服务端发出，浏览器只拿到金额和原因。
- **零依赖**：不 import 任何 Harness 包，本地目录安装无需解析依赖。

## 安装

### 从 GitHub 安装

在 DeepSeek Harness 中打开 **Plugins → Add plugin**，填写：

```
github:silentmorningche/dsh-balance-monitor
```

### 从本地目录安装

把仓库克隆到本地，用 **Plugins → Add plugin → 本地目录** 选择该文件夹。没有依赖需要安装。

安装后启用插件，并**重启一次 DeepSeek Harness**，让 Host 半加载。

## 使用

徽标位于会话标题栏右侧工具区。

| 指示灯 | 含义 |
| --- | --- |
| 绿色 | 当前提供方有新鲜读数 |
| 琥珀 | 显示的是上一次读数，已标记过期 |
| 灰色 | 当前提供方没有读数 |

点击徽标展开面板：

- **刷新**：立即重读全部提供方，运行时按钮内显示转圈提示。
- **诊断**：对没有读数的提供方探测候选余额路径，并在密钥被拒时说明原因。
- 面板底部显示**精确到秒**的更新时间。

刷新时机：**每轮对话结束后**、提供方目录变化时、手动点击时，以及每 10 分钟一次的兜底刷新。徽标每 15 秒读取一次最新结果。

面板会在**点击外部区域**或按 **Esc** 时自动收起。

## 配置

默认值在插件自带的 `cordis.patch.yml` 里。要覆盖它们，在
`$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中新增一段：

```yaml
- id: balance-monitor
  name: 'dsh-balance-monitor'
  config:
    refreshIntervalMs: 600000
    requestTimeoutMs: 15000
    providers:
      my-gateway:
        provider: my-gateway                  # 模型页里的路由 id
        label: My gateway
        url: /v1/account/balance              # 绝对地址，或相对该路由的路径
        method: GET
        auth: bearer                          # bearer | x-api-key | raw
        path: [data, available_balance]       # 金额在响应中的 JSON 路径
        unit: CNY
        unitPath: [data, currency]            # 可选：从响应里读取单位
        apiKeyEnv: MY_GATEWAY_ADMIN_KEY       # 可选：专用于余额查询的密钥
        platformUrl: https://gw.example.com/  # 可选：点击名称时打开的控制台
```

| 字段 | 必填 | 含义 |
| --- | --- | --- |
| `provider` | 否 | 该规则适用的路由 id；省略则作为兜底规则 |
| `label` | 否 | 覆盖显示名称 |
| `url` | 是 | 余额接口。绝对地址，或相对于该路由 baseURL 的路径 |
| `method` | 否 | `GET`（默认）或 `POST` |
| `auth` | 否 | `bearer`（默认）、`x-api-key`，或 `raw`（Authorization 直接放密钥） |
| `path` | 否 | 金额的 JSON 路径。省略时先试常见字段名，再做有界搜索 |
| `unit` | 否 | 金额旁显示的单位 |
| `unitPath` | 否 | 单位在响应中的 JSON 路径（响应自带币种时使用） |
| `apiKeyEnv` | 否 | 余额查询使用的凭据引用；缺省回退到该路由自身的密钥 |
| `platformUrl` | 否 | 点击提供方名称时打开的控制台地址 |

凭据引用始终通过凭据存储解析，**不会写进配置**。

## 内置提供方支持

| 提供方 | 余额接口 | 说明 |
| --- | --- | --- |
| DeepSeek | `GET /user/balance` | 使用 `DEEPSEEK_API_KEY`，币种从响应读取 |
| Moonshot / Kimi（开放平台） | `GET /v1/users/me/balance` | 平台密钥即可 |
| MiniMax | `GET /v1/account/balance` | 需要**管理员（集团）密钥**；模型密钥会被拒：`api key is not an admin key`。存为 `MINIMAX_ADMIN_API_KEY` 后内置规则会自动使用 |
| 智谱 / Z.ai（Coding Plan） | `GET /api/monitor/usage/quota/limit` | 仅套餐账号，且认证用**裸密钥**。按量付费密钥会返回「当前用户不存在」，无法出值 |
| 阿里云百炼 | 无 | Token 套餐网关没有余额接口 |
| 其他 | — | 自定义规则，或用诊断功能寻找可用路径 |

控制台链接：`platform.deepseek.com`、`platform.minimax.cn` / `platform.minimax.io`、
`platform.kimi.com` / `platform.kimi.ai`、`bigmodel.cn`、`z.ai`、`bailian.console.aliyun.com`。

## 诊断

MiniMax、智谱这类网关**先鉴权后路由**，所以"路径不对"和"密钥被拒"可能返回同样的状态。**诊断**会先试规则自带的地址，再对该提供方的配置主机试一组候选路径，回报：

- `200` —— 该路径可用
- `401` / `403` —— 在路由之前就被拒绝
- `404` —— 已路由，但路径不存在
- `0` —— 连接未建立（TLS 拦截、离线）

面板会用中文说明原因：需要管理员密钥 / 该 Key 无对应套餐账号 / Key 被拒绝 / 请求被拒绝。只有状态码和截断的响应片段会传到浏览器，**密钥会从片段中抹除**。

## 工作原理

Host 半通过 `ctx.llm.listConfigurableProviders()` 发现提供方，从当前配置读每条路由的端点与凭据引用，经 `ctx.credentials.resolve()` 解析密钥，再请求余额接口。Client 半从插件在 GUI 既有 HTTP 服务上注册的一条资源路由
（`/dsh-balance-monitor/balance`）读取结果。

两半都不 import 任何 Harness 包——所需服务全部从 context 取得——这正是本地链接的插件包无需安装依赖的原因。

## 隐私与数据

插件完全运行在你本地的 DeepSeek Harness 内。

- **读取什么**：提供方目录、每条路由的端点与凭据引用，以及你配置的提供方返回的余额响应。
- **凭据在哪**：Harness 的凭据存储，位于你的机器上。每次请求在 Host 侧解析，不会发往浏览器，也不会发往作者。
- **什么会离开本机**：只有你主动触发的余额请求，发往你自己配置的提供方。**无遥测、无统计、无上报**。
- **浏览器看到什么**：金额、单位、失败原因。诊断只返回 HTTP 状态码和抹除密钥后的短片段。

## 商标与免责

本项目与任何模型提供方**无隶属、无背书、无赞助关系**。文中出现的 DeepSeek、MiniMax、Moonshot、Kimi、Zhipu、BigModel、GLM、Z.ai、Alibaba Cloud、Model Studio（百炼）、Qwen 等名称均为其各自所有者的商标，**仅用于标识余额来源**。仓库不包含任何厂商 Logo 或品牌素材；图标为原创作品。

余额数字来自提供方自身的 API，仅供参考，**不是账单级数据**，以提供方控制台为准。你需对自己的账户、密钥以及是否遵守各提供方服务条款负责。完整声明见 [NOTICE.md](NOTICE.md)。

## 开发与自测

`selftest.mjs` 用模拟上下文验证 Host 半：路由注册、规则选择、去重、凭据处理、轮末刷新与诊断。**无需网络、无需安装 Harness**。

```sh
node selftest.mjs
```

## 许可证

MIT © 2026 silentmorningche —— 见 [LICENSE](LICENSE)。`LICENSE` 采用 MIT 标准英文文本（法律上以英文原文为准）。本项目不含第三方代码，也没有运行时依赖；详见 [NOTICE.md](NOTICE.md)。
