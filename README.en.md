# Balance Monitor for DeepSeek Harness

English | [中文](README.md)

See what is left on every model account you have bound, without leaving the chat.

A small badge in the session header shows the balance of the provider serving
the model this session is using — switch the model in the composer and the
badge follows. Click it to list every provider you configured, each with its
own reading or a dash, and click a provider name to open its console.

## Features

- **Follows the session's model.** The badge reads the provider behind the
  current model, so a model switch switches the number. No cross-provider
  substitution: when the current provider has no reading the badge shows `-`.
- **Every configured provider is listed.** A provider you add in
  **Settings → Models** appears immediately, even before it has a balance rule.
- **Only numbers it can prove.** A provider that answered shows its amount; one
  that did not shows a dash with the reason on hover. A failed request never
  becomes a zero balance.
- **Keeps the last good reading.** A transient network failure marks the amount
  stale instead of blanking it.
- **Built-in diagnostics.** For gateways that authenticate before they route,
  one click tries the candidate balance paths with your stored key and reports
  statuses, without exposing the key.
- **Your keys stay on the Host.** Balance requests run server-side; the browser
  receives amounts and reasons only.
- **No dependencies.** The plugin imports no Harness package, so installing from
  a local directory needs no dependency resolution.

## Install

### From GitHub

In DeepSeek Harness, open **Plugins → Add plugin** and install this repository:

```
github:silentmorningche/dsh-balance-monitor
```

### From a local directory

Clone the repository, then use **Plugins → Add plugin → local directory** and
select the folder. Nothing else to install: the plugin has no dependencies.

After installing, enable it and restart DeepSeek Harness once so the Host half
loads.

## Using it

The badge sits in the session header's right-aligned utilities.

| Dot | Meaning |
| --- | --- |
| green | the current provider has a fresh reading |
| amber | the current provider's last reading is kept, marked stale |
| grey | the current provider has no reading |

Click the badge for the panel:

- **Refresh** re-reads every provider now, with a spinner while it runs.
- **Diagnose** probes candidate balance paths for providers that have no
  reading, and names the cause when a key is refused.
- The update time is shown to the second.

Readings refresh when a conversation turn ends, when the provider directory
changes, on demand, and by a ten-minute safety refresh. The badge re-reads the
latest snapshot every fifteen seconds, and the panel closes on an outside click
or Escape.

## Configuration

Defaults live in the bundle's `cordis.patch.yml`. To override them, add a row to
`$DSH_HOME/profiles/<profile>/cordis.patch.yml`:

```yaml
- id: balance-monitor
  name: 'dsh-balance-monitor'
  config:
    refreshIntervalMs: 600000
    requestTimeoutMs: 15000
    providers:
      my-gateway:
        provider: my-gateway                  # route id from the Models page
        label: My gateway
        url: /v1/account/balance              # absolute, or relative to the route
        method: GET
        auth: bearer                          # bearer | x-api-key | raw
        path: [data, available_balance]       # JSON path to the amount
        unit: CNY
        unitPath: [data, currency]            # optional: read the unit from the body
        apiKeyEnv: MY_GATEWAY_ADMIN_KEY       # optional: a key just for balances
        platformUrl: https://gw.example.com/  # optional: console opened on click
```

| Field | Required | Meaning |
| --- | --- | --- |
| `provider` | no | Route id this rule applies to; omit to make it a fallback rule |
| `label` | no | Display name override |
| `url` | yes | Balance endpoint. Absolute, or a path relative to the route's base URL |
| `method` | no | `GET` (default) or `POST` |
| `auth` | no | `bearer` (default), `x-api-key`, or `raw` for a bare `Authorization` header |
| `path` | no | JSON path to the amount. Omitted, the plugin tries common field names, then a bounded search |
| `unit` | no | Currency or unit label shown next to the amount |
| `unitPath` | no | JSON path to the unit, when the response names its own currency |
| `apiKeyEnv` | no | Credential reference for the balance call; falls back to the route's own key |
| `platformUrl` | no | Console opened by clicking the provider name |

The credential reference is always read through the credential store, never
from configuration.

## Built-in provider support

| Provider | Balance API | Notes |
| --- | --- | --- |
| DeepSeek | `GET /user/balance` | Uses `DEEPSEEK_API_KEY`; reads the wallet currency from the body |
| Moonshot / Kimi (open platform) | `GET /v1/users/me/balance` | Works with the platform key |
| MiniMax | `GET /v1/account/balance` | Requires an administrator (group) key; a model key is refused with `api key is not an admin key`. Store it as `MINIMAX_ADMIN_API_KEY` and the built-in rule picks it up |
| Zhipu / Z.ai (Coding Plan) | `GET /api/monitor/usage/quota/limit` | Quota plan only, and the endpoint wants the bare key. A pay-as-you-go key answers 「当前用户不存在」 and produces no reading |
| Alibaba Cloud Model Studio | none | The token-plan gateway exposes no balance path |
| Others | — | Add a rule, or use Diagnose to find a working path |

Console links: `platform.deepseek.com`,
`platform.minimax.cn` / `platform.minimax.io`, `platform.kimi.com` /
`platform.kimi.ai`, `bigmodel.cn`, `z.ai`, `bailian.console.aliyun.com`.

## Diagnostics

Gateways such as MiniMax and Zhipu authenticate before they route, so a wrong
path and a rejected key can answer the same status. **Diagnose** tries the
rule's own endpoint first and then a fixed list of candidate paths against the
provider's configured host, and reports:

- `200` — this path answers
- `401` / `403` — refused before routing
- `404` — routed, path does not exist
- `0` — the connection was refused (TLS interception, offline)

The panel states the cause in your language: needs an administrator key, no
plan account for this key, key rejected, or request rejected. Only statuses and
a short snippet cross to the browser, with the credential removed.

## How it works

The Host half discovers providers through `ctx.llm.listConfigurableProviders()`,
reads each route's endpoint and credential reference from the active
configuration, resolves the key through `ctx.credentials.resolve()`, and queries
the balance endpoint. The Client half reads the readings from one resource route
the plugin registers on the HTTP server the GUI already runs
(`/dsh-balance-monitor/balance`).

Both halves import no Harness package — services are taken from the context —
which is what lets a locally linked bundle work without a dependency install.

## Privacy and data

The plugin runs entirely inside your DeepSeek Harness installation.

- **What it reads:** the provider directory, each route's endpoint and
  credential reference, and the balance responses from the providers you
  configured.
- **Where credentials live:** in the Harness credential store, on your machine.
  They are resolved on the Host for each request and never sent to the browser
  or to the author.
- **What leaves your machine:** only the balance requests you cause, addressed to
  the provider you configured. No telemetry, analytics, or usage reporting.
- **What the browser sees:** amounts, units, and failure reasons. The diagnostic
  returns HTTP statuses and a short response snippet with the credential
  removed.

## Trademarks and disclaimer

This project is not affiliated with, endorsed by, or sponsored by any model
provider. Product names, including DeepSeek, MiniMax, Moonshot, Kimi, Zhipu,
BigModel, GLM, Z.ai, Alibaba Cloud, Model Studio and Qwen, are trademarks of
their respective owners and appear only to identify the service a balance is
read from. No provider logo or brand asset is included; the icon is original
work.

Balance figures come from the provider's own API and are informational, not
billing-grade. The provider's console is authoritative. You are responsible for
your accounts, your keys, and compliance with each provider's terms of service.
See [NOTICE.md](NOTICE.md) for the full statement.

## Development

`selftest.mjs` exercises the Host half against a fake context: route
registration, rule selection, deduplication, credential handling, turn-end
refresh, and the diagnostic. It needs no network and no Harness install.

```sh
node selftest.mjs
```

## License

MIT © 2026 silentmorningche — see [LICENSE](LICENSE). The project bundles no
third-party code and declares no runtime dependencies; see
[NOTICE.md](NOTICE.md).
