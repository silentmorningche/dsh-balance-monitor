# NOTICE

本文件为法律声明，中英对照；如有歧义以中文为准。
This file states the project's legal position in Chinese and English; the Chinese
text prevails if the two differ.

## 版权 / Copyright

dsh-balance-monitor

版权所有 (c) 2026 silentmorningche
Copyright (c) 2026 silentmorningche

依据 MIT 许可证授权，完整条文见 [LICENSE](LICENSE)。
Licensed under the MIT License; the full text is in [LICENSE](LICENSE).

## 第三方代码 / Third-party code

本项目**不包含任何第三方源代码**，也**没有运行时依赖**。运行的全部内容都是本项目自己的代码：Host 半、Client 半、规则引擎，以及为本项目原创绘制的图标。因为没有引入他人代码，此处无需转载其许可头。

This project bundles **no third-party source code** and declares **no runtime
dependencies**. Everything it executes is its own source: the Host half, the
Client half, the rule engine, and the icon, which was drawn for this project. No
license headers from other projects are reproduced here because none of their
code is included.

插件运行于 DeepSeek Harness 之上并使用其扩展点，但**不复制、不再分发** Harness 的代码。
The plugin runs inside DeepSeek Harness and uses the extension points Harness
offers, but it does not copy or redistribute Harness code.

## 商标 / Trademarks

本项目与任何模型提供方**无隶属、无背书、无赞助关系**。文中的产品名称仅用于标识余额读取的服务来源：

- DeepSeek、DeepSeek Harness 为其各自所有者的商标。
- MiniMax 为 MiniMax 的商标。
- Moonshot、Kimi 及其标识为 Moonshot AI 的商标。
- Zhipu、BigModel、GLM、Z.ai 为其各自所有者的商标。
- Alibaba Cloud、Model Studio（百炼）与 Qwen 为阿里巴巴集团的商标。

**本仓库不包含任何厂商 Logo、品牌素材或受版权保护的美术资源**；图标与界面元素均为原创。

This project is not affiliated with, endorsed by, or sponsored by any model
provider. Product names appear only to identify the service a balance is read
from. DeepSeek and DeepSeek Harness, MiniMax, Moonshot, Kimi, Zhipu, BigModel,
GLM, Z.ai, Alibaba Cloud, Model Studio (百炼) and Qwen are trademarks of their
respective owners. **No provider logo, brand asset, or copyrighted artwork is
included in this repository**; the icon and all interface elements are original
work.

## 提供方接口与你的账户 / Provider APIs and your account

插件通过各提供方的**公开 API** 读取余额，使用你**本机存储**的凭据。它不向作者发送任何数据，也不采集任何遥测。

- 你对自己的账户与 API 密钥负责，并需自行妥善保管。
- 自动化余额查询可能受提供方服务条款或速率限制约束，接入前请查阅相应条款。
- 余额数字来自提供方，可能存在延迟、取整，或使用提供方选定的单位。它们**仅供参考，不具账单效力**，以提供方控制台为准。
- 部分接口需要更高权限的密钥（管理员密钥或集团密钥），是否授予由你决定。

The plugin reads balance information from each provider's own public API, using
credentials that you store locally in DeepSeek Harness. It sends nothing to the
author and collects no telemetry.

- You are responsible for your own accounts and API keys, and for keeping them
  confidential.
- Automated balance queries may be addressed by a provider's terms of service or
  rate limits. Review the terms of any service you connect.
- Balance figures come from the provider and may be delayed, rounded, or
  denominated in a unit the provider chooses. They are informational, not
  billing-grade; the provider's own console is authoritative.
- Some endpoints require a key with elevated privileges (an administrator or
  group key). Granting that is your decision.

## 免责 / No warranty

本软件按 MIT 许可证"**按现状**"提供，不附带任何明示或默示担保。作者不对使用本软件产生的任何索赔、损害或其他责任负责，包括基于所显示余额作出的决策。

The software is provided "as is", without warranty of any kind, as stated in the
MIT License. The authors are not liable for any claim, damage, or other
liability arising from its use, including decisions made on the basis of a
displayed balance.
