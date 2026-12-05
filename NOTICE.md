# NOTICE

## Copyright

dsh-balance-monitor
Copyright (c) 2026 silentmorningche

Licensed under the MIT License. See [LICENSE](LICENSE) for the full text.

## Third-party code

This project bundles no third-party source code and declares no runtime
dependencies. Everything it executes is its own source: the Host half, the
Client half, the rule engine, and the icon, which was drawn for this project.
No license headers from other projects are reproduced here because none of
their code is included.

The plugin runs inside DeepSeek Harness and uses the extension points that
Harness offers, but it does not copy or redistribute Harness code.

## Trademarks

This project is not affiliated with, endorsed by, or sponsored by any model
provider. Product names appear only to identify the service a balance is read
from:

- DeepSeek and DeepSeek Harness are trademarks of their respective owners.
- MiniMax is a trademark of MiniMax.
- Moonshot, Kimi and their logos are trademarks of Moonshot AI.
- Zhipu, BigModel, GLM and Z.ai are trademarks of their respective owners.
- Alibaba Cloud, Model Studio (百炼) and Qwen are trademarks of Alibaba Group.

No provider logo, brand asset, or copyrighted artwork is included in this
repository. The icon and all interface elements are original work.

## Provider APIs and your account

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

## No warranty

The software is provided "as is", without warranty of any kind, as stated in
the MIT License. The authors are not liable for any claim, damage, or other
liability arising from its use, including decisions made on the basis of a
displayed balance.
