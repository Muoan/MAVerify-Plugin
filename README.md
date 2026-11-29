# 🤣MAVerify-Plugin 插件说明

[![GitHub](https://img.shields.io/badge/GitHub-MAVerify--Plugin-black)](https://github.com/Muoan/MAVerify-Plugin)
![MAVerify](https://img.shields.io/badge/MAVerify-1.2.0-blue)
![Yunzai](https://img.shields.io/badge/Yunzai-v3-green)
![Node](https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen)

> 让 Yunzai 遇到游戏验证码时，自动交给 **游戏验证程序（MA-MYS）** 处理。
> 程序地址：`https://verify.yzai.top/`

---

## ⚠️先看这里：

**本插件由 AI 创作 / AI 辅助编写。**

- 验证码接管依赖宿主插件内部方法，**不保证所有 Yunzai 版本、所有宿主版本、所有账号、所有题型都正常**；
- **不保证 100% 自动通过**，但支持自动重新挑战、自动重试；
- 使用前请备份，重要账号请自行评估风险；
- 遇到问题请提交 Issue，并附上日志、版本和复现步骤；
- 如果用了之后只会说“怎么怎么样”“比不了什么什么”，又不肯提供可复现信息，那大可不必来；正常的评价、测评和问题反馈欢迎。

---

## 😍插件介绍：

**本插件只做一件事：把宿主遇到的游戏极验挑战，转交给游戏验证程序，拿回 `validate` 后继续原请求。**

支持的宿主：

- **Yunzai-genshin**
- **miao-plugin**
- **xiaoyao-cvs-plugin**（实验性）

接管的场景：

- Yunzai-genshin / miao：查询角色、体力、深渊等数据时遇到的 `1034 / 10035`
- xiaoyao：账号密码登录、游戏社区签到 / 帖子验证码、游戏每日签到

插件不修改宿主源码，不把账号密码发给游戏验证程序；`single` 模式不发送 Cookie，`refresh` 模式会把 Cookie 作为账号上下文交给程序用于重新创建挑战，详见下面的「游戏验证要求」。

---

## 🚦游戏验证能力与模式：

### 支持情况

- **V3 游戏验证：程序侧已支持并通过真实链路验证**
- **V4【预验证】：程序侧已做简易适配，但游戏平台目前暂未实际下发 V4，真实情况以平台下发为准**
- 插件自动接管目前以 **V3** 为主；等游戏平台/宿主实际下发 V4 后再做完整验证

### 两种挑战模式

| 模式 | 说明 | 是否发送 Cookie | 适用 |
| --- | --- | --- | --- |
| `single` | 单次挑战，失败就失败，不重新创建挑战 | 不发送 | 所有入口 |
| `refresh` | 自动重新挑战：失败后由程序用账号上下文重新创建挑战再试 | **发送账号 Cookie** | 目前用于 Yunzai-genshin / miao 查询链路 |

`refresh` 模式最多挑战次数由游戏验证程序面板配置，默认 3 次，范围 1–5 次。接口会返回 `attempts` 和 `refreshed`。

> **本插件不保证百分比自动通过。**
> `refresh` 只是提高重试机会：失败后需要插件把当前账号上下文和挑战提交给程序，程序重新创建挑战后再解一次；如果仍然失败，需要重新触发原命令。
>
> xiaoyao 的登录 / 社区 / 游戏签到挑战类型与查询链路不同，当前固定走 `single`，不发送 Cookie。

---

## 🔑KEY 获取：

游戏验证程序初创，**需要大量测试游戏验证成功率、查找错误、提高成功率**，欢迎各位测评。遇到问题可以反馈，会视情况处理修复。

> 支持正常评价和问题反馈；如果只是一边使用一边拿别家来贬低、又不提供可复现信息，那大可不必来。

为了防止资源滥用 / 恶意请求，现开启 **KEY 模式**：

1. 加入交流群：[872488071](https://qm.qq.com/q/fygo4HB8Q0)
2. 在群内申请 KEY
3. 每周 **500 请求额度**，超额可补充
4. 把 KEY 填到 `config.json` 的 `api.key`

> KEY 不要发到公开群、截图或仓库；泄露后可能被他人消耗额度。

---

## 😒安装插件：

<details>
<summary>展开/收起</summary>

### 1. 放入插件目录

```bash
cd Yunzai/plugins
git clone https://github.com/Muoan/MAVerify-Plugin.git
```

或手动把整个 `MAVerify-Plugin` 文件夹放到：

```text
Yunzai/plugins/MAVerify-Plugin/
```

### 2. 重启 Yunzai

插件没有 npm 依赖，Node.js >= 18 即可。

首次启动会自动生成：

```text
Yunzai/data/MAVerify-Plugin/config.json
```

### 3. 填写程序地址和 KEY

```json
{
  "api": {
    "url": "https://verify.yzai.top/",
    "key": "你的KEY",
    "challengeMode": "refresh"
  }
}
```

- `api.url` 填 `https://verify.yzai.top/`，插件会自动使用新版 `POST /MA/v2`
- `api.key` 填群里申请的 KEY
- `challengeMode` 可选 `refresh`（自动重新挑战）或 `single`（单次挑战）
- 如果 `api.url` 填旧版 `/MA` 或 `/pass_uni`，仍兼容，但只能 `single`，不支持自动重新挑战

### 4. 检查

QQ 发送：

```text
#游戏验证测试
#游戏验证状态
```

`#游戏验证测试` 会请求 `/health`，能看到版本、题型、挑战模式就说明通了。

</details>

---

## 😁配置说明：

配置文件：

```text
Yunzai/data/MAVerify-Plugin/config.json
```

完整默认值：

```json
{
  "enabled": true,
  "api": {
    "url": "https://verify.yzai.top/",
    "key": "",
    "challengeMode": "refresh",
    "timeoutMs": 130000,
    "accountParam": true,
    "maxConcurrent": 2
  },
  "behavior": {
    "isHigh": true,
    "replyOnFailure": false
  },
  "adapters": {
    "genshinMiao": {
      "enabled": true
    },
    "xiaoyao": {
      "enabled": true,
      "login": true,
      "bbs": true,
      "sign": true,
      "fallbackManual": true
    }
  },
  "stats": {
    "enabled": true,
    "keep": 200
  }
}
```

| 配置 | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 插件总开关 |
| `api.url` | `https://verify.yzai.top/` | 游戏验证程序地址；新版自动使用 `/MA/v2` |
| `api.key` | `""` | 群里申请的 KEY；没开强制 KEY 可留空 |
| `api.challengeMode` | `refresh` | `refresh` 自动重新挑战；`single` 单次挑战 |
| `api.timeoutMs` | `130000` | 单次请求超时，5000–180000 |
| `api.accountParam` | `true` | 旧版 GET 接口是否带 `account`；新版用 JSON account |
| `api.maxConcurrent` | `2` | 同时最多几个游戏验证请求，1–8 |
| `behavior.isHigh` | `true` | 创建挑战时 `is_high=true` |
| `behavior.replyOnFailure` | `false` | 失败时是否在 QQ 补提示 |
| `adapters.genshinMiao.enabled` | `true` | Yunzai-genshin / miao 查询验证码 |
| `adapters.xiaoyao.enabled` | `true` | xiaoyao 接管总开关 |
| `adapters.xiaoyao.login` | `true` | 账号密码登录 `crack_geetest` |
| `adapters.xiaoyao.bbs` | `true` | 社区签到 / 帖子 `bbsGeetest` |
| `adapters.xiaoyao.sign` | `true` | 游戏每日签到 `geetest` |
| `adapters.xiaoyao.fallbackManual` | `true` | 游戏验证失败时回退 xiaoyao 原流程 |
| `stats.enabled` | `true` | 是否写统计文件 |
| `stats.keep` | `200` | 最近记录保留条数 |

> **为什么 Yunzai-genshin 和 miao 只有一个开关？**
> 两者最终都走同一个 `MysInfo.checkCode → mys.req.err`，Handler 里拿不到可靠的“调用方插件”标识，所以合并为 `adapters.genshinMiao.enabled`，不做假开关。

改完配置发：

```text
#游戏验证重载
```

---

## 📤游戏验证要求：插件会提交什么数据？

新版接口：

```http
POST https://verify.yzai.top/MA/v2
Content-Type: application/json
X-API-Key: 你的KEY
```

### `single` 单次模式

```json
{
  "mode": "single",
  "gt": "当前 gt",
  "challenge": "当前 challenge",
  "account": {
    "uid": "123456789"
  }
}
```

- 只提交公开挑战 `gt/challenge`
- `account.uid` 仅用于程序台账
- **不提交 Cookie**
- 不重新创建挑战

### `refresh` 自动重新挑战模式

```json
{
  "mode": "refresh",
  "gt": "当前 gt",
  "challenge": "当前 challenge",
  "account": {
    "uid": "123456789",
    "game": "gs",
    "region": "cn",
    "kind": "verification",
    "cookie": "账号 Cookie",
    "deviceId": "设备 ID",
    "deviceFp": "设备指纹",
    "headers": {
      "user-agent": "插件 UA",
      "x-rpc-app_version": "插件版本",
      "x-rpc-client_type": "5",
      "x-rpc-device_id": "设备 ID",
      "x-rpc-device_fp": "设备指纹"
    }
  }
}
```

`refresh` 模式下：

- 插件把当前挑战 + 账号上下文提交给游戏验证程序；
- 程序用这份上下文调用游戏固定接口重新 `createVerification`；
- 新挑战继续解题，最多按程序面板配置的次数重试；
- 返回 `mode`、`attempts`、`refreshed`；
- **只有这个模式会把 Cookie 交给游戏验证程序**，因为重新创建挑战必须用到账号上下文。

> 游戏验证程序只访问固定的游戏域名，不需要账号密码；Cookie 仍然是敏感凭据，不能接受的话请把 `challengeMode` 改为 `single`。
>
> xiaoyao 当前固定 `single`，不会提交 Cookie。

---

## 😘接管范围：

### 会接管

| 宿主 | 功能 | 接管入口 | 模式 |
| --- | --- | --- | --- |
| **Yunzai-genshin** | 角色 / 体力 / 深渊等查询 | `mys.req.err` | `refresh` / `single` |
| **miao-plugin** | 同上 | 复用 Yunzai-genshin 的 `MysInfo` | `refresh` / `single` |
| **xiaoyao** | 账号密码登录 | `crack_geetest` | `single` |
| **xiaoyao** | 游戏社区签到 / 帖子验证码 | `bbsGeetest` | `single` |
| **xiaoyao** | 游戏每日签到 | `geetest` | `single` |

### 不会接管

| 场景 | 原因 |
| --- | --- |
| 国际服 | 只走国服游戏接口 |
| V4 自动重新挑战 | 程序侧 V4 仍是预验证/简适配，游戏平台暂未实际下发 |
| `5003 / 10041` 设备校验 | 属于设备/账号异常，不是纯验证码 |
| 未安装 / 版本不匹配的 xiaoyao | 找不到对应方法会自动跳过 |
| 其他插件 | 不改宿主代码；可调用全局 `MAVerify.solve()` |

### 接管流程

```text
宿主请求游戏接口
  → 返回 1034 / 10035
  → 宿主钩子交出 gt / challenge
  → 插件 POST /MA/v2
  → 程序返回 validate（refresh 时可能已重新挑战）
  → 插件 verifyVerification 换游戏 challenge
  → 带 x-rpc-challenge 重试原请求
```

---

## 🧩命令：

| 命令 | 权限 | 说明 |
| --- | --- | --- |
| `#游戏验证帮助` | 所有人 | 显示帮助 |
| `#游戏验证状态` | 主人 | 版本、接口、挑战模式、接管开关、今日统计 |
| `#游戏验证统计` | 主人 | 成功率、按类型、最近记录 |
| `#游戏验证测试` | 主人 | 检查 `/health` 和挑战模式 |
| `#游戏验证重载` | 主人 | 重新读取配置并重装接管 |

命令前缀 `#` 可省略。

---

## 🔁自动重试、成功率与风控：

- **不保证 100% 自动通过**；`refresh` 只是自动重新挑战、增加一次机会；
- `refresh` 失败后，插件需要把当前账号上下文和挑战提交给程序，程序重新创建挑战；如果仍然失败，需要重新触发原命令；
- 游戏验证程序面板可配置最多挑战次数，默认 3，最大 5；
- 同一账号短时间大量请求、恶意刷接口，程序会按 **IP / UID / KEY** 拉黑；
- 极验按 IP 限流时会出现 `服务端forbidden`，只能冷却，不要连续压测；
- 如果 `refresh` 缺少可用 Cookie 上下文，插件会自动降级为 `single`，不会发送 Cookie。

---

## 😂更新：

```bash
cd Yunzai/plugins/MAVerify-Plugin
git pull
```

然后发：

```text
#游戏验证重载
```

只改 `config.json` 不需要重启，发 `#游戏验证重载` 即可。

---

## 🆘遇到问题：

| 现象 | 先检查 |
| --- | --- |
| `#游戏验证测试` 失败 | 游戏验证程序是否在线、`api.url`、KEY |
| KEY 无效 / 额度用尽 | 群内申请或补充额度 |
| 一直 1034 | 是否国服、设备指纹、程序日志里 validate 是否成功 |
| `server forbidden` | 极验 IP 限流，等几分钟 |
| xiaoyao 没接管 | 看 `[xiaoyao]` 日志；版本不匹配会跳过 |
| 宿主更新后失效 | 宿主内部方法变了，需要适配新版本 |

### 提交 Issue 请带上

1. `#游戏验证状态` 的版本和挑战模式
2. Yunzai / 宿主插件版本
3. 触发命令或操作
4. `[MAVerify]` 相关日志
5. `/health` 返回
6. `config.json`（**把 key 打码**）

> 请到 [Issues](https://github.com/Muoan/MAVerify-Plugin/issues) 提交问题。
> 不要贴完整 Cookie、API KEY、账号密码；只发“不能用”没有日志，很难定位。

---

## ⚠️AI 创作与免责声明：

**本插件由 AI 创作 / AI 辅助编写。**

- 已做 32 个单元测试和游戏验证程序健康检查，但**没有在真实 QQ 链路上长期跑完整生产验证**；
- 验证码接管依赖宿主内部方法，宿主更新后可能失效；
- 游戏验证成功率取决于程序、极验风控、账号设备和题型，**不保证每次成功**；
- `refresh` 模式需要把账号 Cookie 交给游戏验证程序用于重新创建挑战，请自行评估；
- 请勿使用本插件进行恶意刷接口、批量请求或其他违规用途，否则可能被程序拉黑 IP / UID / KEY；
- 因使用本插件导致的账号风控、验证失败、宿主异常等问题，请先停止使用并提交 Issue。

---

## 📄License

MIT
