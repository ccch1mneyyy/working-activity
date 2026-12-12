<p align="center">
  <a href="README.md">English</a> · <b>中文</b>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/hero-zh-dark.webp">
    <img src="../../../docs/assets/hero-zh-light.webp" alt="dsh-working-activity：DeepSeek Harness 实时工作状态行插件" width="100%">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a>（DSH）的实时工作状态行插件。agent 干活期间，把会话持久事件流与实时模型输出折叠成一行，经会话投影同步呈现在 TUI、Web UI 与桌面 GUI，不为界面额外写会话日志（<a href="../../../docs/dsh-working-activity.md">完整文档</a> · <a href="../../../docs/gui-compatibility.md">桌面端兼容</a>）。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-working-activity"><img alt="npm 版本" src="https://img.shields.io/npm/v/dsh-working-activity?style=flat-square&label=npm&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ccch1mneyyy/working-activity/ci.yml?style=flat-square&label=CI&color=4B67B4&labelColor=2B3245"></a>
  <a href="LICENSE"><img alt="许可证 BSD-3-Clause" src="https://img.shields.io/npm/l/dsh-working-activity?style=flat-square&label=%E8%AE%B8%E5%8F%AF%E8%AF%81&color=4B67B4&labelColor=2B3245"></a>
  <a href="package.json"><img alt="Node 版本要求" src="https://img.shields.io/node/v/dsh-working-activity?style=flat-square&label=node&color=4B67B4&labelColor=2B3245"></a>
</p>

| | |
| --- | --- |
| **包名** | `dsh-working-activity` (`v0.7.1`) |
| **宿主** | DSH `0.1.0-rc.6` 至 `0.3.0-rc.1`（主开发线；npm `latest` 为 `0.2.2-rc.5`；见[兼容性](#兼容性)） |
| **界面** | TUI（`dsh-tui`） · Web UI · 桌面 GUI（`deepseek-harness-desktop`） |
| **传输** | 会话投影 `workingActivity`；可选的 ignorable `plugin:working-activity/status` 记录 |
| **子路径导出** | `.`、`./client`、`./config`、`./events`、`./frames`、`./invariant`、`./lang`、`./projection`、`./status` |
| **Peer 策略** | 全部 12 项框架 `peerDependencies` 在 `peerDependenciesMeta` 均标为 `optional: true` |
| **运行时** | Node `^22.19 \|\| >=24` |
| **许可证** | BSD-3-Clause |

<br>

<a id="quick-install"></a>
<h3 align="center">快速安装</h3>

<p align="center">自挂载 bundle——一条命令装进 profile，直接覆盖 Web UI 与桌面 GUI，无需手动配置挂载行。</p>

```sh
dsh plugin --profile <profile> add dsh-working-activity
```

<p align="center">
  <sub>使用 <code>dsh-tui</code> 时它已自动依赖并挂载本插件（固定 <code>publish: false</code>）——直接安装 <code>@deepseek-harness-tui/dsh-tui</code> 即可，不要向同一个 profile 再单独 add 一次。</sub>
</p>

<br>

<h3 align="center">一次折叠，三个界面</h3>

<p align="center">Node 半边持有状态机并导出 <code>workingActivity</code> 会话投影。<code>dsh-tui</code>、Web UI 与 Tauri 桌面端渲染的都是同一行，没有任何界面重复实现相位逻辑。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/f-surfaces-zh-dark.webp">
    <img src="../../../docs/assets/f-surfaces-zh-light.webp" width="100%" alt="TUI、Web UI 与桌面 GUI 渲染同一条实时工作状态行">
  </picture>
</p>

<br>

<h3 align="center">紧凑 HUD 与实时阻塞状态</h3>

<p align="center">上下文压力、待办进度、后台作业、Agent Team、目标轮次、计划模式与排队插话收进状态行末尾。等待审批、重试退避或上下文压缩时，Web UI 与桌面端会呈现对应的视觉状态。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../../docs/assets/f-hud-states-zh-dark.webp">
    <img src="../../../docs/assets/f-hud-states-zh-light.webp" width="100%" alt="紧凑 HUD 徽章与审批、重试、压缩、失败视觉状态">
  </picture>
</p>

<br>

## 目录

- [功能](#功能)
- [工作原理](#工作原理)
- [环境要求](#环境要求)
- [安装](#安装)
  - [TUI](#tui)
  - [Web UI](#web-ui)
  - [桌面 GUI](#桌面-gui)
- [配置](#配置)
- [投影契约](#投影契约)
- [会话记录契约](#会话记录契约)
- [兼容性](#兼容性)
- [架构](#架构)
- [开发](#开发)
- [故障排查](#故障排查)
- [隐私与安全](#隐私与安全)
- [许可证](#许可证)

## 功能

- **相位感知的状态行。** 状态行按 `waiting` → `thinking` → `tool` → `done` 推进。每个相位拥有独立的文案池、轮换节奏与耗时格式；已结算相位展示固定的收尾摘要，而不是继续跳动的计时器。
- **真实的工具活动。** 运行中的工具渲染为*动词 + 参数细节 + 已耗时*（`跑个命令 npm test · 12s`）。结果与调用按精确 call id 配对；已结算的失败工具展示失败文案并带 `✗` 标记（`minimal` 模式同样保留 `✗`）。
- **回合摘要。** `turn/end` 后状态行变为 `搞定 ✓ · 4 工具 · 总1m23s · 想12s 干11s`——完成工具数、思考耗时与干活耗时——并短暂钉住最后一个工具片段。
- **任务级总用时。** `总` 计时的是整轮任务，而不是单条消息回合。用户在回合进行中插话时，下一条 `next-turn` 输入留在队列里，任务跨回合继续；回合结束时队列为空才结束任务，下一条消息开启新任务。done 摘要里的工具数、思考/干活耗时与 token 也按任务聚合。任务边界依赖持久的 `agent/inbox/spliced` 事件（`0.1.7+`）；缺少该信号的旧宿主线退回按回合计时。
- **紧凑 HUD。** 状态行末尾拼接会话运行事实：上下文压力（`ctx 62%`，达到警告阈值加 `⚠`，危险阈值加 `⛔`）、待办进度（`2/5 待办`）、后台任务、直接子代理或 Agent Team 成员与活跃 `teamTasks`（兼容 `0.2.2+` 毕业后的持续队友）、持久目标轮次、计划模式、排队输入。每项信号都可单独开关；宿主没有发布时直接省略。
- **实时自述。** `narrate` 默认开启：插件注入一条简短的系统提示词约定，让模型在每个步骤开头写一行 `⏵ …`，实时浮现在状态行中，持久消息里仍然保留。设为 `narrate: false` 时既省略提示词段，也禁止从模型输出提取 `⏵`。
- **双语、按特性开关的文案。** 中英文案池、日间/深夜变体、长思考分档、周末与节假日文案、稀有彩蛋、工具连击、模型切换梗与失败文案都可独立开关。`phrases: false` 或 `mode: minimal` 渲染朴素功能标签。
- **构造上无侵入。** 插件不注册工具、不追加 surface 事件、不进入派生模型历史。唯一可能影响提示词的部分是可选的自述约定。
- **可选的不变量伴生插件。** `./invariant` 校验本包自己的活动快照——legacy `activity/status` 事件与当前 `plugin:working-activity/status` 记录两种拼写——检查相位词表、非空 `line` 与有限非负指标，覆盖已加载会话及之后的每次追加。
- **一次折叠，三个界面。** Node 半边持有状态机；TUI、Web UI 与 GUI 只渲染投影值，没有界面重新实现相位逻辑。

## 工作原理

Node 半边为每个会话维护一个 `ActivityTracker`，消费四类输入：

1. **持久会话事件**——`turn/start`、`step/start`、`assistant/message`、`tool/call`、`tool/result`、`turn/end`、`assistant/attempt`、`model/selection`，以及压缩、审批与重试信号。
2. **实时 assistant-stream 帧**——`agent/assistant-stream`（`start` / `chunk` / `end`），在当前宿主线上承载流式增量、首 token 时刻与 `⏵` 自述。
3. **agent 状态**——`agent/status`（`idle` / `running`）。
4. **HUD 特性事件**——`request/context`（路由上下文窗口）、`todo/write`、`job/registered` / `job/settled`、`subagent/catalog`、`team/member` / `team/task` / `team/mode`、`goal/change`、`plan/mode` 与 `agent/inbox/spliced`。旧宿主线缺少某个信号属于能力缺失而非损坏，对应徽章直接省略。

tracker 渲染纯文本状态行，并通过两条通道对外提供同一个值：

- **投影**——`workingActivity` 会话投影折叠持久日志并下发给客户端，是 TUI、Web UI 与桌面 GUI 的传输通道。
- **持久记录**——`publish: true` 时，快照还会作为只记日志的记录追加，供重放会话日志的消费者使用。DSH `0.2.x` 上是 ignorable 的 `plugin:working-activity/status` 记录；旧走廊降级为 legacy `activity/status` 事件。

| 相位 | 进入条件 | 示例行 |
| --- | --- | --- |
| `waiting` | 回合已开启，模型尚未产出 token | `等待模型响应 · 总3s` |
| `thinking` | 收到实时 token 或 reasoning 增量 | `嗯…让我捋捋 · 总12s` |
| `tool` | 有 `tool/call` 尚未收到结果 | `跑个命令 npm test · 12s` |
| `done` | 回合已结束 | `搞定 ✓ · 4 工具 · 总1m23s · 想12s 干11s` |
| `idle` | 没有进行中的回合 | *（不渲染）* |

## 环境要求

- 组合了 agent loop 与至少一个界面（TUI、Web UI 或桌面 GUI）的 DSH profile。
- Node `^22.19 || >=24`。
- `pnpm`（官方 `dsh plugin` CLI 安装 profile 插件时会调用它）。

## 安装

本包是**自挂载 bundle**，全部 12 项框架 peer（`@deepseek-ai/*`、`react`）均在 `peerDependenciesMeta` 标为 `"optional": true`，避免 `pnpm` 拉下重复宿主副本，并让 `0.2.1+` 中已缺失的可选宿主服务（如冻结于 `0.2.0-rc.2` 的 `@deepseek-ai/dsh-invariants`）不阻塞安装。本包声明了 `dsh.bundle.patch`（`cordis.patch.yml`），官方 CLI 安装后会自动把它追加进 `dsh.profile.bundles`，启动时自动把 `working-activity` 行插入组合树。

```sh
dsh plugin --profile <profile> add dsh-working-activity
```

调整配置时，在 profile 用户层（`$DSH_HOME/profiles/<profile>/cordis.patch.yml`）**按 id** 覆盖该行的 `config`，不要插入第二个同 id 行：

```yaml
- id: working-activity
  config:
    lang: en
    publishIntervalMs: 500
```

检查组合结果：

```sh
dsh --profile <profile> --dump-config
```

### TUI

TUI 支持随 `dsh-tui`（如 `0.20.2`，以 DSH `0.2.2-rc.5` 为主验证目标）提供。`dsh-tui` 依赖本包，并通过 `@deepseek-harness-tui/dsh-tui/working-activity` 挂载（该 re-export 把 `publish` 固定为 `false`），直接从 `workingActivity` 投影渲染工作状态行。`dsh-tui` 及其他宿主也可以直接导入 `./frames` 预设、`./config` 解析器、`./lang` 辅助函数（`langNow`、`setLangOverride`、`invalidateLangCache`）与 `./projection` 定义。

把 `dsh-tui` 装进 profile 即可；本插件作为依赖自动到达，不要向同一个 profile 再单独 add 一次：

```sh
dsh plugin --profile <profile> add @deepseek-harness-tui/dsh-tui
dsh --profile <profile>
```

宿主直接组合本包时也可独立使用；若宿主提供 `ctx.tuiPrompt`，插件会注册 `${activity}` 模板值，可在 prompt 模板中启用：

```yaml
- id: tui
  config:
    theme:
      leftPrompt: '${cwd}${git/worktree}${activity}${model}${context}'
```

当前 DSH 线不组合 `tuiPrompt`；在这条线上投影是 TUI 的唯一传输通道，上述模板值是惰性的。

### Web UI

将插件装进组合了 Web 客户端的 profile，然后启动该 profile（官方 `web` profile 也可以直接 `dsh web`）：

```sh
dsh plugin --profile <profile> add dsh-working-activity
dsh --profile <profile>
```

浏览器半边是随包发布的客户端 bundle（`lib/client.js`）。宿主的 client-module loader 扫描 loader 条目中的 `dsh.client` 声明，把 bundle 交给 shell。bundle 在 `conversation.input.dock` 注册一个条目——id `activity`、order `15`——渲染为 composer 上方的一行暗色状态：

- 相位色呼吸标记、宿主组合好的整行文案与本回合工具数（支持 `stalled` 与 `failed` 视觉状态）；
- 首个值到达之前或相位为 `idle` 时不渲染、不占位；
- 处于 `live` 状态时，各挂载面板各自每秒本地重算耗时并在标签页隐藏时暂停，因为投影只在已提交事件折叠时才更新。

`package.json` 中声明的客户端编队：

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "inject": [
      "@deepseek-ai/dsh-client-ui-conversation",
      "@deepseek-ai/dsh-client-ui-renderer",
      "@deepseek-ai/dsh-client-ui-session"
    ]
  }
}
```

`dsh.client.inject` 列的是**启动行（boot row）**（必须先到达的包依赖），不是 Cordis 服务注入。客户端插件自己导出的 `inject` 是 `['slots']`。`@deepseek-ai/dsh-client-ui-slots` 是 shell 种子模块而非 boot row，因此不列在 `dsh.client.inject` 中。

### 桌面 GUI

桌面 GUI（`deepseek-harness-desktop`，Tauri）复用 Web 客户端入口：同一份 `platform: "web"` 声明、同一个 `conversation.input.dock` 座位、同一次 `useProjection('workingActivity')` 读取与同一套宿主会话投影。插件运行在内核 Web 客户端里（`0.2.0–0.2.2` 为 React `18.3.1`，`0.2.3-alpha.4+` / `0.3.0` 为 React `19`），不在 GUI 宿主的 React 树中；`react` peer 范围（`^18.2.0 || ^19.0.0`）同时覆盖两者，React 19 宿主不会把第二份 React 副本带进 bundle。

GUI 侧要求与 Web UI 一致：组合上述三个 boot row，并在 shell 模块种子表中提供 `react/jsx-runtime`。已验证契约、证据与已知限制见 [`docs/gui-compatibility.md`](../../../docs/gui-compatibility.md)。

## 配置

所有键均可选，缺省使用下表 schema 默认值。在 profile 用户层按 `id` 覆盖 `working-activity` 行的配置。

| 键 | 类型 | 默认值 | 含义 |
| --- | --- | --- | --- |
| `phrases` | `boolean` | `true` | 俏皮文案池。`false` 渲染朴素功能标签；`mode: minimal` 在未显式设置时关闭它。 |
| `publish` | `boolean` | `false` | 为会话日志重放型消费者追加只记日志的工作状态记录。DSH `0.2.x` 上是 ignorable 记录（`plugin:working-activity/status`），不影响 resume；旧走廊降级为 legacy `activity/status` 事件。第一方界面读取投影，不需要开启。见[会话记录契约](#会话记录契约)。 |
| `tickMs` | `number` | `500` | 宿主重绘定时器开关（`0` 关闭宿主定时器，进入纯事件驱动模式；任意正值 `100–5000` 步长 `50` 启用基于 `nextWakeAt` 的事件驱动单次调度，无 500 ms 人为轮询上限）。 |
| `publishIntervalMs` | `number` | `2000` | 状态行稳定时两次发布记录的最小间隔（`500–30000`，步长 `500`）。 |
| `detailLimit` | `number` | `40` | 路径、命令与模式等细节的最大展示长度（`8–120`）。 |
| `customActions` | `object` | `{}` | 工具名 → 动作文案池，大小写不敏感匹配。示例：`{"my_deploy": ["部署一下", "上线中"]}`。 |
| `narrate` | `boolean` | `true` | 向系统提示词注入 `⏵` 自述约定并展示提取出的行。设为 `false` 时既省略提示词段，也禁止提取 `⏵`，完全由事件推导。 |
| `lang` | `'auto' \| 'zh' \| 'en'` | `'auto'` | 文案语言。`auto` 解析顺序：`./lang` 显式覆盖 → `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` → 操作系统 locale → 默认回退。 |
| `frames` | `string` | `'moon8'` | 帧预设名。对 UI 消费者是信息性的；`dsh-tui` 自行解析持久化的帧选择。 |
| `mode` | `'lively' \| 'minimal'` | `'lively'` | `minimal` 只保留功能性信息（朴素标签、失败工具 `✗` 标记、无俏皮文案池）；`context` HUD 仍保留。 |
| `features` | `object` | `{}` | 单特性开关；显式值优先于 `mode` 默认值。 |
| `customPhrases` | `string[]` | `[]` | 追加到基础思考文案池的额外短句（深夜时段同样生效）。 |
| `showTokPerSec` | `boolean` | `false` | 流式输出时显示估算的 `~tok/s` 前缀（由增量文本推导，不是 provider 的 usage）。 |
| `workRemindAt` | `number` | `0` | 跨回合累计活跃工作时长达到该小时数后提示休息（不计空闲间隔；`0–24`，`0` 关闭）。 |
| `hud` | `boolean` | `true` | 紧凑 HUD 后缀的总开关；`false` 隐藏全部徽章。 |
| `contextWarnAt` | `number` | `80` | 上下文压力达到该百分比时给 `ctx` 徽章加 `⚠`。 |
| `contextDangerAt` | `number` | `95` | 达到该百分比时改用 `⛔`。 |
| `debugLog` | `boolean` | `false` | 将每个不同渲染行的 JSON 追踪追加到 `~/.dsh-tui/working-activity-debug.log`（或 `DSH_WORKING_ACTIVITY_DEBUG_LOG` 指定的路径）。 |

`features` 接受并由 tracker 实际生效的特性开关（共 17 项）：

`phrases`、`rareEggs`、`nightPhrases`、`weekend`、`holidays`、`combo`、`failPhrases`、`modelQuips`、`continuePhrases`、`context`、`todos`、`jobs`、`subagents`、`team`、`goal`、`plan`、`queue`。

HUD 开关在 `lively` 模式下默认开启；`minimal` 保留 `context`（告警属于功能信息），其余默认关闭，除非在 `features` 中显式打开。后缀最多四个徽章（`done` 时五个），按操作优先级排序：`context`、`jobs`、`todos`、`team`/`subagents`、`goal`、`plan`、`queue`。

## 投影契约

投影键是 `workingActivity`，在宿主组合了 `sessionProjections` 服务时注册；没有投影注册表的 profile 会干净跳过，不报错。

| 字段（DSH `0.2.x` 定义） | 含义 |
| --- | --- |
| `key` | `'workingActivity'` |
| `stateSchema` | 在持久化折叠状态投入使用前校验它。 |
| `stateVersion` | 持久化缓存失效版本；快照形状或折叠语义变更时递增。 |
| `init(header, inheritedEventCount)` | 空日志的初始状态。 |
| `apply(state, event)` | 纯转换。对本单元不建模的事件返回**同一个引用**，宿主据此跳过所有下游工作。 |
| `wire.viewSchema` | 客户端值离开宿主前进行校验。 |
| `wire.view(state)` | 渲染完整的客户端值。 |
| `wire.summary` | 设为 `false`，避免 DSH `0.2.2+` 会话列表摘要读取为侧边栏每个冷会话触发 `workingActivity` 折叠。 |

同一个定义对象同时携带旧注册表拼写——顶层 `schema`、`viewSchema`、`view` 以及零参数 `init`——因此无需运行时版本探测，就能注册到 `0.1.0-rc.6`、`0.1.2-alpha.2`、`0.1.7-rc.2` 与 `0.2.x` 的注册表。在 DSH `0.2.2+` 上，插件保留 `register()` 返回的 `ProjectionHandle` 并优先通过 `handle.stateOf(session)` 读取状态（旧线回退 `registry.stateOf(session, key)`），把只在实时阶段存在的事实（当前 `⏵` 自述与首 token 时刻）叠加到折叠值上；没有该接口的宿主回退到已结算消息携带的自述。

客户端插件通过 session 标准 kit 读取该值：

```ts
const activity = useProjection('workingActivity')
```

<details>
<summary><b>WorkingActivityView 客户端结构、本地跳秒与引用复用</b></summary>
<br>

```ts
interface WorkingActivityView {
  phase: 'idle' | 'waiting' | 'thinking' | 'tool' | 'done'
  line: string            // 宿主渲染出的整行文案
  live: boolean           // 活跃相位，其耗时文本应在客户端继续跳秒
  label?: string          // 当前工具动作或阶段标签
  detail?: string         // 路径 / 命令 / 模式片段
  phrase?: string         // 当前俏皮文案或 ⏵ 自述
  toolCount: number       // 本回合已完成的工具数（done 阶段为任务级总数）
  phaseStartedAt: number  // 当前相位开始的 epoch 毫秒
  toolStartedAt?: number  // 当前展示的（最旧）工具开始的 epoch 毫秒
  taskStartedAt?: number  // 当前任务开始的 epoch 毫秒（跨用户插话）
  turnStartedAt: number   // 当前回合开始的 epoch 毫秒（idle 时为 0）
  updatedAt: number       // 最后一次折叠事件的时间戳
  lang: 'zh' | 'en'       // 渲染 line 时使用的语言
  stalled?: 'approval' | 'retry' | 'compaction' // 活跃阻塞原因（供 UI 样式区分）
  failed?: boolean        // 已结算工具或回合是否以失败结束
}
```

因为投影是事件驱动的，两次折叠之间 `line` 可能落后于墙钟。wire 值携带时间戳，客户端据此在本地重算那个会动的片段（片段形状无法识别时回退到宿主原文）。`tool` 相位单独暴露 `toolStartedAt`，因为展示的是**最旧**的活跃工具，而并发工具到达时 `phaseStartedAt` 可能已经前移。非 tool 相位的 `总` 从 `taskStartedAt` 计时；`turnStartedAt` 保留为当前回合的开始，用于回合级指标。

连续两次读取字段完全相同时，`view` 会复用上一个 wire 对象。RC2 注册表使用 `Object.is` 比较相邻 view 结果，复用引用正是抑制“内部状态变化但展示值未变”时多余广播的机制。

</details>

## 会话记录契约

`publish: true` 会追加只记日志的工作状态记录，供重放会话日志的消费者使用。该项**默认关闭**：第一方 TUI、Web UI 与桌面 GUI 都读取投影，不需要向共享日志追加。

- **DSH `0.2.x` / `0.3.0`（`0.2.0-rc.2` / `0.2.1-rc.2` / `0.2.2-rc.5` / `0.3.0-alpha.1` / `0.3.0-rc.1`）。** 写入走 `appendPluginRecord()`，记录类型 `plugin:working-activity/status`（`0.2.3-alpha.4+` / `0.3.0` 支持回退解析 `@deepseek-ai/dsh-session-store`；`0.3.0` 上 `dsh-session` 已是库）。宿主将其标记为 `ignorable: true`，无法识别的记录会被保留并跳过，不会让会话无法 resume。
- **旧走廊（`0.1.0-rc.6` 至 `0.1.7-rc.2`）。** 这些宿主没有 `appendPluginRecord`，插件降级为通过 `session.append()` 追加 legacy `activity/status` 会话事件。因该代没有 ignorable 标记，插件在加载时会无条件且幂等地把类型注册进所有可达的 `dsh-session` 副本（包括持久化校验器解析到的那份），保证 resume 与持久化读取可用，也能读取更早写下的日志。若某个读取方解析到插件锚点无法触达的 `dsh-session` 副本，仍存在残余风险；第一方界面不需要开启发布。

<details>
<summary><b>记录载荷结构、发布节奏与不变量伴生插件</b></summary>
<br>

两种拼写的无损 JSON 载荷完全相同（可选字段缺省时省略）：

```ts
{
  phase: 'idle' | 'waiting' | 'thinking' | 'tool' | 'done'
  line: string            // 纯文本状态行，无 ANSI
  label?: string          // 当前工作标签（工具动作 / 阶段）
  detail?: string         // 路径 / 命令 / 模式片段
  phrase?: string         // 当前俏皮文案
  toolCount: number       // 本回合已完成的工具数（done 阶段为任务级总数）
  turnElapsedMs: number   // 距回合开始的毫秒数
  phaseStartedAt: number  // 相位开始的 epoch 毫秒（动画锚点）
}
```

两种拼写都不带 `surfaceOp`，也都不会进入派生模型历史。

- **发布规则：** 状态行变化立即发布；稳定行最多每 `publishIntervalMs` 重发一次，既保持长工具耗时实时，又不刷爆日志。
- **不变量伴生插件：** `./invariant` 同时校验两种拼写——legacy `activity/status` 事件与当前 `plugin:working-activity/status` 记录。

</details>

## 兼容性

Node 半边支持下列宿主线。界面列说明该宿主线上可用的渲染表面；除可选的 `publish: true` 日志重放消费端外，传输通道始终是 `workingActivity` 投影。

| DSH 宿主线 | TUI（`dsh-tui`） | Web UI | 桌面 GUI | 验证 |
| --- | --- | --- | --- | --- |
| `0.1.0-rc.6` | 兼容维护¹ | 不支持 | 不支持 | legacy 投影形状测试；运行时类型注册夹具 |
| `0.1.2-alpha.2` | 兼容维护¹ | 不支持 | 不支持 | `pnpm run test:alpha2`（已发布宿主图夹具） |
| `0.1.7-rc.2` | 支持 | 支持 | 不适用² | 兼容 peer 区间与 `0.1.7` 宿主审计基线 |
| `0.2.0-rc.2` | 支持 | 支持 | 支持³ | GUI `0.22.4` 推荐基线 + GUI 契约门禁 |
| `0.2.1-rc.2` | 支持 | 支持 | 支持³ | `pnpm run test:rc2`（隔离宿主夹具）+ 宿主词表门禁 |
| `0.2.2-rc.5`（npm `latest`） | 支持（`dsh-tui@0.20.2`） | 支持 | 支持³ | `pnpm run test:rc5`（隔离宿主夹具）+ 宿主词表门禁 |
| `0.3.0-alpha.1`（npm `alpha`） | 支持⁴ | 支持⁴ | 支持³ ⁴ | `0.3.0-rc.1` 之前的主测试套件基线；由同一 `^0.3.0-alpha.1` peer 接纳 |
| `0.3.0-rc.1`（npm `next`） | 支持（`dsh-tui` 适配器正迁往此线）⁴ | 支持⁴ | 支持³ ⁴ | 主测试套件 + 全部发布门禁 + client bundle + GUI 契约门禁 |

¹ 为兼容性维护，由隔离夹具 / 形状断言覆盖；主开发树不再针对该线编译。
² 桌面 GUI 使用 `0.2.x` 内核线，`0.1.7-rc.2` 不是 GUI 目标。
³ 桌面 GUI 复用 Web 客户端入口。`deepseek-harness-desktop@0.22.4` 推荐 DSH `0.2.0-rc.2`，该版本在 peer 范围内。已验证契约、证据与剩余限制见 [`docs/gui-compatibility.md`](../../../docs/gui-compatibility.md)。
⁴ `0.3.0-alpha.1`（npm dist-tag `alpha`）即上游 `0.2.3` 线改号，取代此前的 `0.2.3-alpha.4+` 前瞻兼容行。它将 `appendPluginRecord` / `pluginRecordOf` 迁入 `@deepseek-ai/dsh-session-store`（`dsh-session` 改为库），共享模块基线不变但供给方拆分（React `^19.3.1` 由 `immediately` 行 `@deepseek-ai/dsh-client-ui-react` 提供；`dsh-client-ui-slots` / `-ui-primitives` / `-ui-dockkit` 为 `immediately` 行）。每个 `@deepseek-ai/dsh-*` peer（含 `dsh-invariants`）都以 `|| ^0.3.0-alpha.1` 结尾，因为 0.3.0 内核要求每个此类 peer 都接纳运行中的内核版本，否则跳过插件；该区间同样接纳 `0.3.0-rc.1`。`0.3.0-rc.1`（npm dist-tag `next`）把 Cordis / Schemastery 升到正式版 `4.2.0` / `3.20.0`，移除实验包 `@deepseek-ai/dsh-client-ui-rewind`，只改动本插件不涉及的 session-panel 与 subagent 客户端行；shell 模块表、dock 契约与 React 行均未变。两个版本上插件源码都无需改动；Web 与 GUI 由 client bundle 与 GUI 契约静态门禁覆盖，尚未真机运行。已发布的 `dsh-tui@0.20.2` 以 `0.2.2-rc.5` 为目标；`dsh-tui` 的 DSH 适配器正迁往 `0.3.0-rc.1`。

说明：

- **TUI** 需要 `dsh-tui` 版本的 DSH 适配器支持同一条宿主线。`dsh-tui@0.20.2` 以 DSH `0.2.2-rc.5` 为主验证目标（并从 npm 捆绑 `dsh-working-activity@^0.6.0`）；`dsh-tui` 的 DSH 适配器正迁往 `0.3.0-rc.1`。两者都自行维护投影消费，并以 `publish: false` 挂载本包。只有宿主组合了 `ctx.tuiPrompt` 时才注册 `${activity}`，当前 DSH 线不组合该服务。
- **Web UI** 支持 `0.1.7-rc.2`、`0.2.x`（`0.2.0-rc.2` 至 `0.2.2-rc.5`）与 `0.3.0`（`0.3.0-alpha.1`、`0.3.0-rc.1`）客户端编队。在 `0.2.0–0.2.2` 上，浏览器 bundle 按 shell 种子表构建（`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`-ui-slots`、`-ui-primitives`、`-ui-dockkit`）。`0.3.0` 保持同一基线但拆分供给方：shell 只种 `@deepseek-ai/cordis`、`zod` 与 `@deepseek-ai/dsh-client-store`；`immediately` 行 `@deepseek-ai/dsh-client-ui-react` 提供 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client` 与 `@tanstack/react-virtual`；`-ui-slots` / `-ui-primitives` / `-ui-dockkit` 是自答其名的 `immediately` 行。因此该线上 bundle 唯一的运行时导入（`react/jsx-runtime`）由 `@deepseek-ai/dsh-client-ui-react` 提供。
- **Node**：本包 `engines` 声明 `^22.19 || >=24`；DSH `0.3.0` 宿主 CLI 自身要求 Node `^24.22.3 || >=26.13.1`（其库包不声明 engines）。
- **桌面 GUI** 复用 Web 入口：`platform: "web"`、同一 dock 座位与同一投影。peer 范围覆盖 React 19；在 `0.2.0–0.2.2` 上插件运行在内核 Web 客户端（React `18.3.1`）中，不在 GUI 宿主的 React 19 树内。运行 `pnpm run verify:gui` 检查 GUI 契约（插件自检始终执行；GUI 检出不存在时跳过 GUI 侧检查）。
- **旧日志消费者**（如重放会话日志的终端 UI）可在任一支持宿主线上设 `publish: true`：`0.2.x` 写 ignorable 插件记录，旧线降级为 legacy `activity/status` 事件并由注册垫片兜底。
- **HUD 可用性**取决于宿主组合与日志信号：`request/context`、`todo/write`、`goal/change`、`plan/mode`、`team/*`、`subagent/catalog` 在 `0.1.2-alpha.2` 已有；`job/*` 与 `agent/inbox/spliced` 在 `0.1.7+` 出现（`0.1.2-alpha.2` 没有）。缺失信号不渲染徽章，也绝不猜值。

## 架构

```text
src/
  index.ts                 插件入口：行配置、每会话 runtime、
                           TUI prompt 槽位、自述段、发布出口
  status.ts                纯 ActivityTracker 状态机与渲染器
  phrases.ts               双语文案池与选择逻辑
  frames.ts                帧预设（与 dsh-tui 共享）
  lang.ts                  语言解析与文案字典
  config.ts                文件式 working-activity 配置解析器
  projection.ts            workingActivity 会话投影（覆盖所有走廊）
  events.ts                activity/status 事件 + plugin-record 类型合并
  registration.ts          旧走廊的会话事件类型注册垫片
  invariant.ts             可选的 dsh-invariants 伴生插件
  compat/
    session-events.ts      持久 SessionEvent → ActivityEvent
    session-store.ts       appendPluginRecord / pluginRecordOf 查找（0.2.0–0.3.0）
    assistant-stream.ts    实时 agent/assistant-stream 帧 → ActivityEvent
    tool-result.ts         tool/result 的 call id 与失败读取
  client/
    index.ts               客户端入口：dock 注册
    WorkingLine.tsx        dock 组件
    elapsed.ts             本地耗时重算
    activity.ts            投影键的类型合并
    WorkingLine.module.css
cordis.patch.yml           自挂载 bundle patch
```

分层是刻意设计的：`status.ts`、`phrases.ts`、`frames.ts` 与 `lang.ts` 是纯逻辑且注入时钟；所有宿主形状假设集中在 `src/compat/`；客户端半边只导入类型，不做领域折叠。

### 对模型的影响

- **工具：** 不注册任何工具。
- **surface 事件：** 默认不追加。发布的快照只记日志（`0.2.x` 上是 ignorable 插件记录，旧线是 legacy `activity/status` 事件），永远不会到达模型。
- **提示词：** `narrate: true` 时注入一个固定系统提示词段（`⏵` 约定）。设 `narrate: false` 则对提示词零贡献。
- **每次请求 token：** 除上述固定自述段外为零。
- **KV 缓存：** 自述段按语言固定，不随回合变化。

## 开发

```sh
cd packages/activity/working-activity
pnpm install --frozen-lockfile
pnpm run build               # host tsc + client tsc，产物进 lib/types/
pnpm run build:client        # 浏览器 bundle，产物 lib/client.js
pnpm test                    # 单元 + Host 集成测试（vitest）
pnpm run verify:deps         # manifest 依赖与 optional peer 门禁
pnpm run verify:lockfiles    # lockfile 一致性门禁（含 peerDependenciesMeta）
pnpm run verify:host-vocabulary
pnpm run verify:registration # split-tree 校验器注册门禁
pnpm run verify:client-bundle
pnpm run verify:gui          # 桌面 GUI 契约（插件自检始终执行）
pnpm run prepublishOnly      # 全部发布门禁
pnpm run test:alpha2         # 隔离的 0.1.2-alpha.2 宿主夹具
pnpm run test:rc2            # 隔离的 0.2.1-rc.2 宿主夹具
pnpm run test:rc5            # 隔离的 0.2.2-rc.5 宿主夹具（npm latest）
```

主开发图钉在 DSH `0.3.0-rc.1`（npm dist-tag `next`；Cordis `4.2.0`、Schemastery `3.20.0`；冻结包 `@deepseek-ai/dsh-invariants@0.2.0-rc.2`，无更新版本）。`test:alpha2`、`test:rc2` 与 `test:rc5` 各自携带独立锁文件与已发布宿主图，互斥 peer 集合不会混装；`test:rc5` 覆盖 npm `latest`（`0.2.2-rc.5`）。父包重建后必须重装夹具（`pnpm run test:rc2` / `test:rc5` 已包含两步）。

客户端 bundle 是经 `window.__ModuleLoader__.load({ id, factory })` 加载的闭包工厂产物，无浏览器即可校验：loader 契约、模块说明符相对 RC2 种子表的纯度、声明的客户端行，以及 dock 注册与渲染分支。

## 故障排查

<details>
<summary><b>TUI 里没有状态行</b></summary>
<br>

确认插件出现在组合后的 profile 中（`dsh --profile <profile> --dump-config`），并确认 `dsh-tui` 版本支持该宿主线。TUI 读取 `workingActivity` 投影，`publish` 不影响它。

</details>

<details>
<summary><b>Web UI 里没有状态行</b></summary>
<br>

确认已安装包包含 `lib/client.js`、profile 组合了三个 boot row（`conversation`、`renderer`、`session`），且浏览器控制台没有 `MissingClientBundleError`。若是打包改动，运行 `pnpm run verify:client-bundle`。

</details>

<details>
<summary><b>工具数一直是 0，状态行卡在第一个工具上</b></summary>
<br>

这是 `0.1.7-rc.2` 之前的 `tool/result` 关联断裂。升级到当前发布版即可，修复后的代码会从 `message.source.callId` / `message.toolCallId` 读取 call id，并从 `message.isError` 读取失败标记。

</details>

<details>
<summary><b>开启 publish 后会话无法 resume</b></summary>
<br>

在 DSH `0.2.x` / `0.3.0`（`0.2.0-rc.2` 至 `0.3.0-rc.1`）上，发布的快照是 ignorable 插件记录，不会阻塞 resume。旧走廊会尝试向所有可达的 `dsh-session` 副本注册 legacy 类型；若读取方解析到插件无法触达的副本，请关闭 `publish`。第一方界面不需要开启它。

</details>

<details>
<summary><b>不变量伴生插件没有运行</b></summary>
<br>

bundle patch 只挂载 `working-activity` 行。请在 profile 用户层显式插入注册表与伴生行（若组合已挂载 `invariants`，跳过该行）：

```yaml
- insert:
    - id: invariants
      name: '@deepseek-ai/dsh-invariants'
    - id: working-activity-invariant
      name: 'dsh-working-activity/invariant'
```

</details>

<details>
<summary><b>文案语言不对</b></summary>
<br>

在 `working-activity` 行上设置 `lang: zh` 或 `lang: en`，或调整共享解析链（`./lang` 覆盖、`DSH_TUI_LANG`、`~/.dsh-tui/lang.json`、操作系统 locale）。解析出的语言也会随投影下发，客户端据此用同一语言重算耗时。

</details>

<details>
<summary><b>状态行文案不符合预期</b></summary>
<br>

打开 `debugLog: true`：每个不同渲染行都会以 JSON 追加到 `~/.dsh-tui/working-activity-debug.log`，记录推导输入（相位、文案池、槽位）。可用环境变量 `DSH_WORKING_ACTIVITY_DEBUG_LOG` 重定向追踪文件。

</details>

## 隐私与安全

插件不采集数据、不发起网络请求、没有遥测。状态值全部由会话流在本地推导。开启 `publish: true` 时，快照只写入本地会话日志——`0.2.x` 上是 ignorable 插件记录，旧线是只记日志的 `activity/status` 事件——永不进入模型历史。`customActions`、文案池与语言偏好均只保存在本地配置中。

## 许可证

BSD-3-Clause，见 [`LICENSE`](LICENSE)。

仓库根目录的 `pi-working-activity` 扩展是独立包，使用 MIT 许可证；见[仓库 README](../../../README.md)。

<br>

<p align="center"><sub>dsh-working-activity 是 chimney（<a href="https://github.com/ccch1mneyyy">@ccch1mneyyy</a>）维护的社区开源插件，与 DeepSeek 无关联，也不代表 DeepSeek。</sub></p>
