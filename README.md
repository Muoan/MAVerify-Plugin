# 🤣MAVerify-Plugin 插件说明

> 让 Yunzai 遇到米游社验证码时，自动交给 **墨安过码（MA-MYS）** 处理。

[![GitHub](https://img.shields.io/badge/GitHub-MAVerify--Plugin-black)](https://github.com/Muoan/MAVerify-Plugin)
![MAVerify](https://img.shields.io/badge/MAVerify-1.0.3-blue)
![Yunzai](https://img.shields.io/badge/Yunzai-v3-green)
![Node](https://img.shields.io/badge/Node.js-%3E%3D18-brightgreen)

---

## 😍插件介绍：

**本插件只做一件事：把宿主遇到的米游社极验挑战，转交给墨安过码，拿回 `validate` 后继续原请求。**

适合以下场景：

- Yunzai-genshin / miao 查询角色、体力、深渊等数据时遇到 `1034 / 10035`
- xiaoyao 账号密码登录遇到验证码
- xiaoyao 米游社社区签到 / 帖子验证码
- xiaoyao 游戏每日签到验证码

插件不修改宿主源码，不把账号 Cookie 发给过码服务，只发送公开的 `gt`、`challenge` 和游戏 UID。

> ⚠️ **本插件由 AI 创作 / AI 辅助编写。**
> 验证码接管依赖宿主内部方法，**不保证所有 Yunzai 版本、所有插件版本、所有账号、所有题型都正常**，也不保证 100% 过码。
> 使用前请备份；遇到问题请提交 Issue，并附上版本、日志、复现步骤。

---

## 😒安装插件：

<details>
<summary>展开/收起</summary>

### 1. 放入插件目录

```bash
cd Yunzai/plugins
git clone https://github.com/Muoan/MAVerify-Plugin.git
```

或者手动把整个 `MAVerify-Plugin` 文件夹放到：

```text
Yunzai/plugins/MAVerify-Plugin/
```

Windows 下就是：

```text
Yunzai\plugins\MAVerify-Plugin\
```

### 2. 重启 Yunzai

插件没有 npm 依赖，Node.js >= 18 即可。

首次启动会自动生成：

```text
Yunzai/data/MAVerify-Plugin/config.json
```

### 3. 填写 MA-MYS 地址和 KEY

编辑 `config.json`：

```json
{
  "api": {
    "url": "http://127.0.0.1:9645/pass_uni",
    "key": ""
  }
}
```

- `api.url`：MA-MYS 的 `/pass_uni` 或 `/MA`
- `api.key`：MA-MYS 面板里那张 KEY；没开强制 KEY 就留空
- 不要带 `key=`、`?` 或 `&`

### 4. 检查

QQ 发送：

```text
#过码测试
#过码状态
```

`#过码测试` 会请求 MA-MYS 的 `/health`，能看到版本和题型就说明通了。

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
    "url": "http://127.0.0.1:9645/pass_uni",
    "key": "",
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
| `api.url` | `http://127.0.0.1:9645/pass_uni` | MA-MYS 过码接口 |
| `api.key` | `""` | API KEY，没有就留空 |
| `api.timeoutMs` | `130000` | 单次过码超时，5000–180000 |
| `api.accountParam` | `true` | 是否把游戏 UID 作为 `account` 传给 MA |
| `api.maxConcurrent` | `2` | 同时最多几个过码请求，1–8 |
| `behavior.isHigh` | `true` | 创建挑战时 `is_high=true` |
| `behavior.replyOnFailure` | `false` | 失败时是否在 QQ 补提示 |
| `adapters.genshinMiao.enabled` | `true` | Yunzai-genshin / miao 查询验证码 |
| `adapters.xiaoyao.enabled` | `true` | xiaoyao 接管总开关 |
| `adapters.xiaoyao.login` | `true` | 账号密码登录 `crack_geetest` |
| `adapters.xiaoyao.bbs` | `true` | 社区签到 / 帖子 `bbsGeetest` |
| `adapters.xiaoyao.sign` | `true` | 游戏每日签到 `geetest` |
| `adapters.xiaoyao.fallbackManual` | `true` | 墨安失败时回退 xiaoyao 原流程 |
| `stats.enabled` | `true` | 是否写统计文件 |
| `stats.keep` | `200` | 最近记录保留条数 |

> **为什么 Yunzai-genshin 和 miao 只有一个开关？**
> 两者最终都走同一个 `MysInfo.checkCode → mys.req.err`，Handler 里拿不到可靠的“调用方插件”标识。
> 所以合并为 `adapters.genshinMiao.enabled`，不做看似能分开、实际分不开的假开关。

改完配置后发送：

```text
#过码重载
```

---

## 😘接管范围：

### 会接管

| 宿主 | 功能 | 接管入口 | 条件 |
| --- | --- | --- | --- |
| **Yunzai-genshin** | 角色 / 体力 / 深渊等查询 | `mys.req.err` Handler | 国服 `gs/sr/zzz`，`1034/10035` |
| **miao-plugin** | 同上 | 复用 Yunzai-genshin 的 `MysInfo` | 同上 |
| **xiaoyao** | 账号密码登录 | `crack_geetest` | 有 `aigis_captcha_data.gt/challenge` |
| **xiaoyao** | 社区签到 / 帖子验证码 | `bbsGeetest` | `bbsGetCaptcha` 返回 `gt/challenge` |
| **xiaoyao** | 游戏每日签到 | `geetest` | 签到接口返回 `gt/challenge` |

### 不会接管

| 场景 | 原因 |
| --- | --- |
| 国际服 / HoYoLAB | 本插件只走国服 `api-takumi-record.mihoyo.com` |
| 极验 v4 | 当前自动链路只处理 v3 |
| `5003 / 10041` 设备校验 | 属于设备/账号异常，不是纯验证码 |
| 未安装 / 版本不匹配的 xiaoyao | 找不到对应方法会自动跳过 |
| 其他插件 | 不会主动改宿主代码；可调用全局 `MAVerify.solve()` |

### 接管流程

```text
宿主请求米游社
  → 返回 1034 / 10035
  → 宿主钩子交出 gt / challenge
  → MAVerify 调 MA-MYS
  → 拿回 validate
  → verifyVerification 换米游社 challenge
  → 带 x-rpc-challenge 重试原请求
```

---

## 🧩功能介绍 / 命令：

| 命令 | 权限 | 说明 |
| --- | --- | --- |
| `#过码帮助` | 所有人 | 显示帮助 |
| `#过码状态` | 主人 | 查看接口、接管开关、配置路径、今日统计 |
| `#过码统计` | 主人 | 查看成功率、按类型、最近记录 |
| `#过码测试` | 主人 | 检查 MA-MYS `/health` |
| `#过码重载` | 主人 | 重新读取配置并重装接管 |

命令前缀 `#` 可省略。

`#过码状态` 会显示类似：

```text
【MAVerify 状态】
插件：已启用
接口：http://127.0.0.1:9645/pass_uni
配置：.../data/MAVerify-Plugin/config.json
Yunzai-genshin / miao 适配：开启（mys.req.err）
xiaoyao 适配：开启（crack_geetest/bbsGeetest/geetest）
  xiaoyao 功能：登录 开 / 社区 开 / 游戏签到 开
今日：成功 0 / 失败 0
累计：成功 0 / 失败 0（0%）
```

---

## 😂更新：

```bash
cd Yunzai/plugins/MAVerify-Plugin
git pull
```

然后发：

```text
#过码重载
```

或替换整个插件目录后重启 Yunzai。

如果只改了 `config.json`，不需要重启，发 `#过码重载` 即可。

---

## 🆘遇到问题：

### 先看这些

| 现象 | 先检查 |
| --- | --- |
| `#过码测试` 失败 | MA-MYS 是否在跑、`api.url`、端口、KEY |
| 一直 1034 | 是否国服、设备指纹是否稳定、MA 日志里 validate 是否成功 |
| 一直 10035 / icon 失败 | MA 面板是否开启 icon；icon 目前不是必过 |
| `服务端forbidden` | 极验按 IP 限流，等几分钟，别连续压测 |
| xiaoyao 没接管 | 看 `[xiaoyao]` 启动日志；版本不匹配会跳过 |
| 宿主更新后失效 | 宿主内部方法变了，需要适配新版本 |

### 提交 Issue 请带上

1. 插件版本（`#过码状态` 里的版本）
2. Yunzai / 宿主插件版本
3. 触发命令或操作
4. `[MAVerify]` 相关日志
5. MA-MYS `/health` 返回
6. `config.json`（**把 key 打码**）

> 不要贴完整 Cookie、API KEY、账号密码。
> 请到 [Issues](https://github.com/Muoan/MAVerify-Plugin/issues) 提交问题；只发“不能用”没有日志，很难定位。

---

## ⚠️AI 创作与免责声明：

**本插件由 AI 创作 / AI 辅助编写。**

- 插件已做 28 个单元测试和 MA-MYS 健康检查，但**没有在真实 QQ 消息链路上长期跑完整生产验证**；
- 验证码接管依赖宿主内部方法，宿主更新后可能失效；
- 过码成功率取决于 MA-MYS、极验风控、账号设备和题型，**不保证每次成功**；
- 使用前请备份配置和账号数据，重要账号请自行评估风险；
- 因使用本插件导致的账号风控、验证失败、宿主异常等问题，请先停止使用并提交 Issue；
- **有问题请提交问题**，并附上日志和复现步骤，不要只描述“过不了”。

---

## 😊参考项目：

- [TimeRainStarSky/Yunzai-genshin](https://github.com/TimeRainStarSky/Yunzai-genshin)：`MysInfo.checkCode` 的 `mys.req.err` Handler 机制。
- [ctrlcvs/xiaoyao-cvs-plugin](https://github.com/ctrlcvs/xiaoyao-cvs-plugin)：登录、社区签到、游戏签到验证码入口。
- [yoimiya-kokomi/miao-plugin](https://github.com/yoimiya-kokomi/miao-plugin)：通过 Yunzai runtime 复用 `MysInfo`。
- [Muoan/MA-MYS](https://github.com/Muoan/MA-MYS)：墨安过码服务。
- [Muoan/Ymoan-plugin](https://github.com/Muoan/Ymoan-plugin)：README 结构与文案风格参考。

---

## 😍其他：

- 本插件仅供交流学习使用，请勿用于商业或非法用途；
- 过码服务只接收公开挑战，不接收账号 Cookie；
- 请自行保管 `config.json`、API KEY 和账号凭据；
- 素材、接口和宿主插件版权归各自作者所有。

---

## 📄License

MIT
