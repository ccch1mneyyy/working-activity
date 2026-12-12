<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-zh-dark.webp">
    <img src="docs/assets/hero-zh-light.webp" alt="working-activity：面向编码 agent 的实时工作状态行" width="100%">
  </picture>
</p>

<p align="center">
  面向编码 agent 的实时工作状态行：同一套设计维护两个独立发布的 npm 包——<a href="#install">pi CLI 扩展</a>（<code>pi-working-activity</code>）与 <a href="packages/activity/working-activity/README.zh.md">DeepSeek Harness 插件</a>（<code>dsh-working-activity</code>，覆盖 TUI、Web UI 与桌面 GUI；<a href="docs/dsh-working-activity.md">完整文档</a> · <a href="docs/gui-compatibility.md">桌面端兼容</a>）。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/pi-working-activity"><img alt="pi-working-activity" src="https://img.shields.io/npm/v/pi-working-activity?style=flat-square&label=pi-working-activity&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://www.npmjs.com/package/dsh-working-activity"><img alt="dsh-working-activity" src="https://img.shields.io/npm/v/dsh-working-activity?style=flat-square&label=dsh-working-activity&color=4B67B4&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ccch1mneyyy/working-activity/ci.yml?style=flat-square&label=CI&color=4B67B4&labelColor=2B3245"></a>
  <a href="LICENSE"><img alt="许可证 MIT / BSD-3-Clause" src="https://img.shields.io/badge/%E8%AE%B8%E5%8F%AF%E8%AF%81-MIT%20%2F%20BSD--3--Clause-4B67B4?style=flat-square&labelColor=2B3245"></a>
  <a href="https://github.com/ccch1mneyyy/working-activity/stargazers"><img alt="GitHub Star 数" src="https://img.shields.io/github/stars/ccch1mneyyy/working-activity?style=flat-square&logo=github&label=Star&color=4B67B4&labelColor=2B3245"></a>
</p>

<br>

<a id="install"></a>
<h3 align="center">快速安装</h3>

<p align="center">两个平台运行时与配置各自独立，按你用的工具装对应那一个就行。</p>

| 平台 | npm 包 | 安装命令 | 源码 |
| --- | --- | --- | --- |
| **pi CLI** | `pi-working-activity` (`v1.10.0`) | `pi install npm:pi-working-activity` | [`extensions/index.ts`](extensions/index.ts) |
| **DeepSeek Harness (DSH)** | `dsh-working-activity` (`v0.7.1`) | `dsh plugin --profile <profile> add dsh-working-activity` | [`packages/activity/working-activity/`](packages/activity/working-activity/) |

<p align="center">
  <sub>DSH 版是自挂载 bundle，装进 profile 后直接覆盖 TUI、Web UI 与桌面 GUI，无需手动挂载或 runtime 补丁。</sub><br>
  <sub>使用 <code>dsh-tui</code> 时它已自动附带本包，直接安装 <code>@deepseek-harness-tui/dsh-tui</code> 即可，不要向同一个 profile 重复 add。</sub>
</p>

<br>

<h3 align="center">一套状态行，贯穿终端、网页与桌面</h3>

<p align="center">模型正在翻哪个文件、跑哪条命令、已经耗了多久，一行看明白。DSH 侧一次折叠驱动 TUI、Web UI 与桌面端，不额外往会话日志里塞消息。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-surfaces-zh-dark.webp">
    <img src="docs/assets/f-surfaces-zh-light.webp" width="100%" alt="终端、Web UI 与桌面 GUI 上的实时工作状态行">
  </picture>
</p>

<br>

<h3 align="center">模型开口自述，聊天区依然清爽</h3>

<p align="center">每步动手前，模型先写一句「<code>⏵ 查一下报错原因</code>」直达状态行。pi 1.8+ 还能在聊天区把原始 <code>⏵</code> 行弱化或隐藏，不动历史，也不破坏 Prompt Cache。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-narration-zh-dark.webp">
    <img src="docs/assets/f-narration-zh-light.webp" width="100%" alt="模型 ⏵ 自述进入工作状态行并在聊天区保持清爽">
  </picture>
</p>

<br>

<h3 align="center">审批、限流、排队、团队任务，一眼看清</h3>

<p align="center">上下文预警、待办进度、后台作业、Agent Team 成员与排队插话收进紧凑 HUD。卡在审批、重试退避、压缩或等你点确认时，状态行会直接挑明。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-hud-states-zh-dark.webp">
    <img src="docs/assets/f-hud-states-zh-light.webp" width="100%" alt="HUD 徽章与审批、重试、压缩、排队状态展示">
  </picture>
</p>

<br>

<h3 align="center">31 套动画、双语热切、彩蛋与深夜陪伴</h3>

<p align="center">月相、喷水鲸鱼、星火与点阵随手切换，中英双语即时生效。思考太久会自动分档，半夜干活会冒出深夜文案，1/150 掉出炫彩彩蛋；想安静就一键切极简。</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/f-craft-zh-dark.webp">
    <img src="docs/assets/f-craft-zh-light.webp" width="100%" alt="动画预设、双语切换、彩蛋与极简模式">
  </picture>
</p>

<br>

## 两个平台，一套状态行理念

两个版本共享同一套状态机节奏——等待、思考、跑工具、收尾摘要——以及克制的文案风格，但各自紧贴宿主的原生能力，不生搬硬套。

| 维度 | pi 版（`pi-working-activity` `v1.10.0`） | DSH 版（`dsh-working-activity` `v0.7.1`） |
| --- | --- | --- |
| **宿主与运行时** | pi CLI `>= 0.81.0`（PI `1.8+` 完整特性），Node `>= 22.19.0`，无构建直载 TS | DSH `0.1.0-rc.6`–`0.3.0-rc.1`（主开发线 `0.3.0-rc.1`；npm `latest` 为 `0.2.2-rc.5`），Node `^22.19 \|\| >= 24`（DSH `0.3.0` 宿主 CLI 自身要求 `^24.22.3 \|\| >= 26.13.1`），Cordis 插件 + Web bundle |
| **覆盖界面** | pi CLI 终端（并通过 `working-activity:status` 事件总线同步给 `PiPilot` 等扩展） | `dsh-tui`、DSH Web UI、桌面 GUI（`deepseek-harness-desktop`） |
| **通道与存储** | `ctx.ui.setWorkingMessage` / `setWorkingIndicator`，配置存 `~/.pi/agent/working-activity.json` | `workingActivity` 会话投影（默认零日志写入）；可选 `publish: true` 追加 ignorable 记录 |
| **独有能力** | 工具进度百分比与剩余时间 ETA、快工具队列与亚秒耗时粘留、嵌套工具 (`codemode`)、等用户确认暂停计时、聊天区 `⏵` 弱化/隐藏、成本与 token 核算、压缩感知、`git` 分支、`/activity settings` 面板与 `/activity doctor` | 一次折叠服务三端、跨插话任务级总用时、紧凑 HUD（`ctx`/待办/后台任务/子代理/Agent Team 与 `teamTasks`/目标/计划/排队）、Web/GUI 阻塞态 (`approval`/`retry`/`compaction`) 与失败态、多面板独立跳秒、9 个子路径导出 |
| **默认配置 / 模式** | 31 套内置动画（+ `random`，默认 `moon8`），`lively` / `minimal` + 13 项特性开关 | `./frames` 共享预设（默认 `moon8`），`lively` / `minimal` + 17 项特性开关 |
| **许可证** | MIT | BSD-3-Clause |

核心体验在两端保持一致：

- **真实工具活动**：运行中显示动词、参数细节与已耗时（如 `翻翻 src/index.ts`、`跑命令 npm test · 12s`）；失败工具带 `✗` 与随机失败文案。
- **活人感文案与节制**：100+ 条中英双语思考短句穿插冷幽默英文（`lol`、`hm`、`rgrg` 等），长思考按 30 秒 / 1 分钟 / 5 分钟自动分档，凌晨 0–6 点、周末和十个节假日各有彩蛋，游戏梗只放在 1/150 稀有彩蛋池。
- **模型自述（`⏵`）**：默认开启，提示模型在步骤开头写一行 `⏵ …` 实时推到状态行；不想用可随时关闭 `narrate: false`。
- **任务级总用时与收尾摘要**：跨用户插话持续累计整轮任务时间，结束时汇报工具数、想/干耗时拆分（pi 版 ≥3 秒还会附上本轮成本与 token）。
- **无侵入与零遥测**：不注册工具、不污染模型上下文、不发任何网络请求，全部状态都在本地实时推导。

## 详细手册与技术参考

按需展开对应平台文档；DSH 版的完整契约与架构也可直接看 [插件包中文 README](packages/activity/working-activity/README.zh.md)（[English](packages/activity/working-activity/README.md)）。

<details>
<summary><b>pi 版：命令手册与交互面板（/activity）</b></summary>
<br>

pi 版支持 Tab 自动补全（`getArgumentCompletions`），覆盖全部子命令、31 套预设、语言、自述显示与 13 项特性键。

#### `/activity` 子命令一览

| 命令 | 说明 |
| --- | --- |
| `/activity settings` | 打开可搜索设置面板（支持鼠标 `handleMouse` 与 OSC 7501 阻塞态报告），顶部按当前主题实时预览动画与文案，改动即写盘 |
| `/activity doctor` | 检查配置 JSON 与阈值合法性、31 套动画结构、特性键、主题亮暗与真彩模式、配置目录读写权限 |
| `/activity` | 打开动画预设交互选择器 |
| `/activity frames <name>` | 切换预设（如 `/activity frames claude`），`random` 每轮随机 |
| `/activity lang auto\|zh\|en` | 切换中英文或自动检测（热生效） |
| `/activity narrate on\|off` | 开关 `⏵` 模型自述 |
| `/activity narration show\|dim\|hide` | 切换聊天区代码块外独立 `⏵` 行的显示方式：原样 / 弱化引用 / 隐藏（PI `1.8+`） |
| `/activity mode lively\|minimal` | 总模式：活力（全套文案与彩蛋） / 极简（只留真实工具、计时与预警） |
| `/activity feature` | 查看全部 13 项特性开关状态（`*` 表示手动覆盖模式默认） |
| `/activity feature <名> on\|off\|auto` | 单项开关，`auto` 恢复跟随当前模式 |
| `/activity status` | 显示当前完整配置摘要 |
| `/activity warn <0-100>` | 修改黄色上下文预警阈值（`0` 关闭预警，不影响危险阈值） |
| `/activity danger <0\|n>` | 修改红色上下文危险阈值（`0` 关闭） |
| `/activity tps on\|off` | 开关流式 `~tok/s` 估算显示 |
| `/activity remind <0-24>` | 设置累计活跃提醒间隔小时数（`0` 关闭） |
| `/activity phrase add <文案>` | 追加自定义思考短语（最长 48 字符） |
| `/activity phrase list` | 查看已添加的自定义短语 |
| `/activity stats` | 查看本轮与会话统计：工具数、想/干耗时、最大连击、子代理数、花费、token、缓存命中率、思考 token、真实活跃时长 |
| `/activity config export` | 导出当前配置到当前工作目录 `working-activity.export.json` |
| `/activity config import <路径>` | 从文件导入配置并立即生效（支持含空格路径与引号，按 `ctx.cwd` 解析） |

#### pi 版特色行为与 PI 1.8+ 能力

- **工具进度与剩余时间 ETA**：监听 `tool_execution_update`，优先读取结构化 `percent` / `percentage` / `progressPercent` / `current/total`，并识别 bash 等流式输出里的下载、构建、测试与部署阶段及 `%`（普通日志不进入状态行）。运行满 1 秒且存在百分比时自动推算剩余时间（超过 60 秒格式化为 `XmYs`，如 `拉取模型权重 · 42% · 还剩~11s`）。
- **快工具队列与亚秒粘留**：耗时不足 1.5 秒的工具不跳过——排队逐条播报约 1 秒，最后一条粘留约 3 秒，并优先使用 PI 单调时钟 `durationMs` 精确到毫秒（如 `✓ 翻翻 foo.ts · 87ms` / `✗ 跑命令 npm test · 420ms`）。每轮从思考切入第一个工具时还会短暂闪过一句开场过渡语（如「想好了，上手」）。
- **嵌套工具与流式参数感知（PI 1.8+）**：识别 `codemode` / `ctx.executeTool()` 的嵌套调用（`parentToolCallId`），在父工具旁显示 `↳ <子调用>` 且不重复计入顶层工具数或连击；监听 `toolcall_start` / `toolcall_delta`，流式生成大块 `write`/`edit` 参数时立即离开「呼叫模型…」等待态；内置 `tool_search`、`codemode`、`pwsh` 与通用 MCP 参数回退提取。
- **等待用户确认感知（PI 1.8+）**：监听 `ui_prompt_start` / `ui_prompt_end`，弹出确认/选择/输入对话框时立即显示 `等待你确认…` / `Waiting for your input…`，并暂停思考、工具与累计活跃计时，不把等人的时间算成模型耗时。
- **连击、慢工具、子代理与排队**：连续 ≥5 个工具触发 `火力全开×N`（并行计入），≥10 个收尾显示 `十连击`；单工具超 30 秒加 `这个有点慢 ·` 前缀；并行多子代理显示 `小弟×N`；监听 `input` 与 `ctx.hasPendingMessages()`，运行中有排队消息显示 `+N 排队` / `+N queued`；正确识别早期中断（`agent_settled.aborted`）。
- **git 分支上下文**：检测到 `git` / `gh` 等工具或 `bash` / `pwsh` / `powershell` / `cmd` 参数（`command`/`cmd`/`cmdline`）含 `git ` 时展示当前分支（如 `拉代码 · main · 3s`），20 秒异步缓存、刷新时不闪烁，非 git 仓库自动隐藏。
- **上下文预警与常驻 HUD**：每 3 秒检查一次用量，超 `contextWarnAt`（默认 80%）变黄、超 `contextDangerAt`（默认 95%）变红；`contextWarnAt: 0` 仅关黄警不影响红警；开启可选特性 `contextHud` 可在未达阈值时显示轻量 `ctx XX%` 后缀。
- **成本、token 与压缩感知**：每轮结束（≥3 秒）在通知末尾附加花费与 token；监听 `session_compact` / `session_compact_failed`，在压缩成功、取消或失败时给出反馈（`tokensAfter` 缺省时保留 `tokensBefore`），压缩开销计入统计。

| 统计字段 | 数据来源 |
| --- | --- |
| 成本 | pi 官方 `usage.cost.total`（覆盖去重后的主消息、`tool_result.usage`、上下文压缩与 `pi.appendUsage()` `UsageEntry`） |
| token | `input + output + cacheRead + cacheWrite` |
| 缓存命中 | `cacheRead / (input + cacheRead)` |
| 思考 | reasoning token（output 的子集，不重复计费） |

- **流式速率、切换梗、节假日与久坐提醒**：`showTokPerSec: true` 按 `text_delta` 中英文字符实时粗估 `~tok/s`（收尾仍以模型真实 usage 为准）；`/model` 切换模型闪现 2.5 秒定制梗（会话恢复 `source === "restore"` 不打扰），`thinking_level_select` 短暂提示思考档位；自动识别元旦、春节、情人节、愚人节、劳动节、儿童节、万圣节、平安夜、圣诞与跨年并以七彩流光展示；累计活跃每满 `workRemindAt` 小时（默认 3 小时，按真实挂钟增量计算，自动剔除空闲与等用户确认时段）提醒休息。

</details>

<details>
<summary><b>pi 版：完整配置项、31 套动画预设、事件总线与故障排查</b></summary>
<br>

配置文件位于 `~/.pi/agent/working-activity.json`（首次运行自动生成）：

```json
{
  "frames": "moon8",
  "lang": "auto",
  "mode": "lively",
  "narrate": true,
  "narrationDisplay": "show",
  "contextWarnAt": 80,
  "contextDangerAt": 95,
  "showTokPerSec": false,
  "workRemindAt": 3,
  "customPhrases": ["咖啡续上"],
  "customActions": {
    "my_deploy": ["部署一下", "上线中"],
    "format_code": ["格式化", "整理代码"]
  },
  "features": {
    "rareEggs": true,
    "contextHud": false
  },
  "debugLog": false
}
```

#### 配置项全表

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `frames` | `string` | `"moon8"` | 动画预设名（共 31 套），`"random"` 每轮随机 |
| `lang` | `"auto" \| "zh" \| "en"` | `"auto"` | 语言；`"auto"` 按 `PI_LANG` / `LC_ALL` / `LC_MESSAGES` / `LANG` → `Intl` → `zh` 自动识别 |
| `narrate` | `boolean` | `true` | `⏵` 模型自述开关（显式 `false` 关闭） |
| `narrationDisplay` | `"show" \| "dim" \| "hide"` | `"show"` | 聊天区原始 `⏵` 行渲染方式（PI `1.8+` `registerMarkdownTransformer`） |
| `contextWarnAt` | `number` | `80` | 黄色上下文预警阈值（%），`0` 关闭（不影响危险阈值） |
| `contextDangerAt` | `number` | `95` | 红色上下文危险阈值（%），`0` 关闭 |
| `showTokPerSec` | `boolean` | `false` | 流式输出时显示 `~tok/s` 估算速率 |
| `workRemindAt` | `number` | `3` | 累计活跃 N 小时提醒休息，`0` 关闭 |
| `customPhrases` | `string[]` | `[]` | 追加到思考文案池的自定义短句 |
| `customActions` | `object` | — | 自定义工具名 → 文案映射（精确匹配，不按正则执行） |
| `debugLog` | `boolean` | `false` | 调试日志（`~/.pi/agent/working-activity-debug.log`，运行期与启动均限 512KB） |
| `mode` | `"lively" \| "minimal"` | `"lively"` | `"minimal"` 只保留功能性信息 |
| `features` | `object` | — | 单特性开关，显式布尔值覆盖 `mode` 默认 |

#### 13 项特性开关（`features`）

`phrases`（俏皮文案） · `rareEggs`（彩虹彩蛋） · `nightPhrases`（深夜文案） · `weekend`（周末问候） · `holidays`（节假日） · `combo`（工具连击） · `failPhrases`（失败文案） · `modelQuips`（模型/思考档位梗） · `shimmer`（星辉扫过） · `continuePhrases`（打断接梗） · `cost`（成本与 token） · `contextHud`（常驻轻量 `ctx XX%` HUD，默认关） · `queue`（排队消息徽章）。

#### 31 套内置动画预设（+ `random`）

`moon8`（默认） · `claude` · `star2` · `sand` · `triangle` · `box` · `box2` · `corners` · `point` · `layer` · `flip` · `aesthetic` · `hamburger` · `moon` · `whale-spout` · `whale-spin` · `comet` · `breathe` · `dots` · `arrow` · `spark` · `bar` · `braille` · `arc` · `circle` · `grow` · `noise` · `bounce` · `bar2` · `dqpb` · `toggle`（另支持 `random` 每轮随机）。

#### `⏵` 模型自述机制

1. 扩展在 `before_agent_start` 中优先写入 `event.systemPromptOptions.sections.working_activity`（PI `1.8+`，保持 Prompt Cache 命中；旧版 pi 自动回退 `{ systemPrompt }`），约定每步开头单独一行写 `⏵ 你在做什么（≤20 字）`。
2. 每轮与每条消息开始时清空流式缓冲，仅识别行首 `⏵`，处理连续 `⏵` 与无换行正文泄漏，保留 `foo.ts` / `v1.8.0` 等带点标识，剥离 ANSI/OSC 控制字符并按 80 显示列宽截断。
3. 自述最低展示 2 秒，流式活跃期间保持，安静 5 秒后平滑回退到常规文案。
4. `narrationDisplay` 为 `dim` 或 `hide` 时，通过 `pi.registerMarkdownTransformer` 仅在聊天区渲染层弱化为引用块或隐藏代码块外的独立 `⏵` 行，不修改会话历史与发给模型的上下文。

#### 扩展事件总线（`working-activity:status`）

每次状态行变化时，扩展都会向 pi 事件总线广播去除了 ANSI 转义的纯文本快照：

```ts
pi.events.on("working-activity:status", ({ text }: { text: string | null }) => {
  // 工作中为当前纯文本状态行；空闲或回合结束时为 null
});
```

`PiPilot` 等伴生扩展或自定义状态栏可直接订阅该事件复用实时状态，无需耦合终端渲染细节。

#### 主题、终端适配与故障排查

- **色彩与背景安全**：星辉与四层炫彩流光（平滑色相梯度、亮度波浪呼吸、下划线高光扫过、两侧金边花饰轮转）全部使用前景专用重置 `\x1b[39m`（及 `\x1b[22;39m` / `\x1b[24m`），绝不破坏外层背景色；亮色主题（`theme.appearance === "light"`）采用加深对比而非泛白；检测 `theme.getColorMode()`，256 色等非真彩终端自动回退到主题 `accent`。
- **列宽预算**：全程使用 `pi-tui` 的 `visibleWidth` / `truncateToWidth` / `stripTerminalSequences`，窄终端不换行抖动。
- **排错**：运行 `/activity doctor` 自检配置、预设与主题提取状态；或在配置里设 `"debugLog": true` 查看 `~/.pi/agent/working-activity-debug.log`（上限 512KB）。

</details>

<details>
<summary><b>DSH 版：配置、投影/记录契约与版本兼容性矩阵</b></summary>
<br>

DSH 版是自挂载 Cordis bundle，全部 12 项框架 `peerDependencies` 在 `peerDependenciesMeta` 中均标为 `optional: true`（避免拉下重复宿主副本，且不因冻结在 `0.2.0-rc.2` 的 `@deepseek-ai/dsh-invariants` 阻塞安装）。安装后 CLI 的 reconcile 步骤自动将其加入 `dsh.profile.bundles`，启动时 `cordis.patch.yml` 自动插入 `working-activity` 行。

#### 覆盖配置与检查组合

在 profile 用户层（`$DSH_HOME/profiles/<profile>/cordis.patch.yml`）**按 `id` 覆盖**，不要插入第二个同名 `id` 行：

```yaml
- id: working-activity
  config:
    lang: zh
    publishIntervalMs: 500
```

用 `dsh --profile <profile> --dump-config` 核对组合树。使用 `dsh-tui` 时直接安装 `@deepseek-harness-tui/dsh-tui`（它通过 `@deepseek-harness-tui/dsh-tui/working-activity` 挂载本包并固定 `publish: false`，同时复用 `./frames`、`./config`、`./lang`、`./projection` 子路径），不要向同一 profile 再单独 add `dsh-working-activity`。本包共提供 9 个子路径导出：`.`、`./client`、`./config`、`./events`、`./frames`、`./invariant`、`./lang`、`./projection`、`./status`。

#### 三个界面与传输方式

| 界面 | 传输 | 落点与行为 |
| --- | --- | --- |
| **TUI（`dsh-tui`）** | `workingActivity` 投影 | 由 `dsh-tui` 挂载并渲染投影（固定 `publish: false`）；宿主组合 `ctx.tuiPrompt` 时另注册 `${activity}`（当前 DSH 线不组合该服务） |
| **Web UI** | `workingActivity` 投影 | 内置 `lib/client.js` 在 `conversation.input.dock` 注册 `activity`（order `15`），经 `useProjection('workingActivity')` 读取；空闲不占位，支持 `stalled`（`approval` / `retry` / `compaction`）与 `failed` 视觉态，多面板各自本地跳秒并在页面隐藏时暂停 |
| **桌面 GUI** | `workingActivity` 投影 | `deepseek-harness-desktop`（Tauri）复用 `platform: "web"` 入口、同一 dock 座位与 `useProjection`；运行在内核 Web 客户端内，peer `react: ^18.2.0 \|\| ^19.0.0` 同时覆盖 React 18 / 19（详见 [`docs/gui-compatibility.md`](docs/gui-compatibility.md)） |

Web 端不再需要任何 runtime 补丁（`patches/webui-working-activity.patch` 仅用于已退役的 `0.1.0-rc.6`）。

#### DSH 配置项全表

| 键 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `phrases` | `boolean` | `true` | 俏皮文案池；`false` 渲染朴素标签 |
| `publish` | `boolean` | `false` | 为日志重放消费者追加工作状态记录：`0.2.x` 写 ignorable `plugin:working-activity/status`（不影响 resume），旧线降级为 legacy `activity/status`；第一方界面读投影，不需要开启 |
| `tickMs` | `number` | `500` | 宿主重绘定时器开关（`0` 或 `100–5000` 步长 `50`）：`0` 为纯事件驱动（零定时器）；正值按 `nextWakeAt` 精确单次唤醒 |
| `publishIntervalMs` | `number` | `2000` | 稳定行最小发布间隔（`500–30000`，步长 `500`） |
| `detailLimit` | `number` | `40` | 路径、命令与模式最大展示长度（`8–120`） |
| `customActions` | `object` | `{}` | 工具名 → 动作文案池（大小写不敏感） |
| `narrate` | `boolean` | `true` | 注入 `⏵` 自述约定并实时展示；`false` 同时省略提示词段并禁止提取 `⏵` |
| `lang` | `'auto' \| 'zh' \| 'en'` | `'auto'` | `auto` 依次读取 `./lang` 显式覆盖 → `DSH_TUI_LANG` → `~/.dsh-tui/lang.json` → 系统 locale |
| `frames` | `string` | `'moon8'` | 帧预设名（供 UI 消费者读取） |
| `mode` | `'lively' \| 'minimal'` | `'lively'` | 花哨 / 极简（`minimal` 保留 `context` HUD 与失败 `✗` 标记） |
| `features` | `object` | `{}` | 17 项单特性开关：`phrases` `rareEggs` `nightPhrases` `weekend` `holidays` `combo` `failPhrases` `modelQuips` `continuePhrases` `context` `todos` `jobs` `subagents` `team` `goal` `plan` `queue` |
| `customPhrases` | `string[]` | `[]` | 追加思考短语（深夜时段同样生效） |
| `showTokPerSec` | `boolean` | `false` | 流式 `~tok/s` 估算 |
| `workRemindAt` | `number` | `0` | 跨回合累计活跃 N 小时提醒休息（`0–24`，`0` 关闭） |
| `hud` | `boolean` | `true` | 紧凑 HUD 总开关（最多 4 徽章，`done` 时 5 徽章，按 context → jobs → todos → team/subagents → goal → plan → queue 排序） |
| `contextWarnAt` | `number` | `80` | `ctx` 徽章加 `⚠` 阈值（%） |
| `contextDangerAt` | `number` | `95` | `ctx` 徽章加 `⛔` 阈值（%） |
| `debugLog` | `boolean` | `false` | 将每个不同渲染行以 JSON 追加到 `~/.dsh-tui/working-activity-debug.log`（或 `DSH_WORKING_ACTIVITY_DEBUG_LOG`） |

#### 投影与会话记录契约要点

- **`workingActivity` 会话投影**：设 `wire.summary: false`（避免 DSH `0.2.2+` 为侧边栏冷会话触发折叠），优先使用 `register()` 返回的 `ProjectionHandle.stateOf(session)`（旧线回退 `registry.stateOf`）叠加实时 `⏵` 自述与首 token 时刻；携带 `phaseStartedAt` / `toolStartedAt` / `taskStartedAt` / `turnStartedAt` / `stalled` / `failed` 供客户端本地重算耗时与样式区分；字段未变时复用 wire 对象引用配合 `Object.is` 抑制多余广播。
- **可选日志记录（`publish: true`）**：DSH `0.2.x` / `0.3.0` 通过 `appendPluginRecord()` 写入 `ignorable: true` 的 `plugin:working-activity/status`（`0.2.3-alpha.4+` / `0.3.0` 支持回退解析 `@deepseek-ai/dsh-session-store`），绝不破坏 resume；旧走廊（`0.1.0-rc.6`–`0.1.7-rc.2`）自动降级为 legacy `activity/status` 并通过幂等垫片向可达的 `dsh-session` 副本注册类型。不变量伴生插件 `./invariant` 同时校验两种拼写（需在 profile 用户层显式挂载）。

#### 版本兼容性矩阵

| DSH 宿主线 | TUI（`dsh-tui`） | Web UI | 桌面 GUI | 验证 |
| --- | --- | --- | --- | --- |
| `0.1.0-rc.6` | 兼容维护 | 不支持 | 不支持 | legacy 投影形状测试、类型注册夹具 |
| `0.1.2-alpha.2` | 兼容维护 | 不支持 | 不支持 | `pnpm run test:alpha2` |
| `0.1.7-rc.2` | 支持 | 支持 | 不适用 | 兼容 peer 区间与 `0.1.7` 宿主审计基线 |
| `0.2.0-rc.2` | 支持 | 支持 | 支持（GUI `0.22.4` 推荐内核） | GUI 契约门禁与兼容 peer 区间 |
| `0.2.1-rc.2` | 支持 | 支持 | 支持 | `pnpm run test:rc2`、宿主词表门禁 |
| `0.2.2-rc.5`（npm `latest`） | 支持（`dsh-tui@0.20.2`） | 支持 | 支持 | `pnpm run test:rc5`、宿主词表门禁 |
| `0.3.0-alpha.1`（npm `alpha`，即原 `0.2.3` 线） | 支持 | 支持 | 支持 | `0.3.0-rc.1` 之前的主测试套件基线；同一 `^0.3.0-alpha.1` peer 区间 |
| `0.3.0-rc.1`（npm `next`） | 支持（`dsh-tui` 适配器正迁往此线） | 支持 | 支持 | 主测试套件、全部发布门禁、client bundle 与 GUI 契约门禁 |

<sub>HUD 信号按宿主能力自动显现：<code>request/context</code>、<code>todo/write</code>、<code>goal/change</code>、<code>plan/mode</code>、<code>team/*</code>、<code>subagent/catalog</code> 在 <code>0.1.2-alpha.2</code> 已有；<code>job/*</code> 与跨插话任务边界 <code>agent/inbox/spliced</code> 从 <code>0.1.7+</code> 出现（更早宿主自动退回按回合计时）。已知限制：每会话单状态行；DSH 无工具进度百分比事件，长工具只显示已耗时；Web/GUI 秒数本地重算；不变量伴生插件需显式插入。完整细节见 <a href="packages/activity/working-activity/README.zh.md">插件包 README</a> 与 <a href="docs/dsh-working-activity.md">docs/dsh-working-activity.md</a>。</sub>

</details>

<details>
<summary><b>常见问题（FAQ）</b></summary>
<br>

**模型自述（`⏵`）会影响 Prompt Cache 命中吗？**

不会。pi `1.8+` 优先写入独立的 `event.systemPromptOptions.sections.working_activity`（按语言静态固定，不随回合变动）；DSH 版的系统提示词段同样按语言固定，KV 缓存安全。如果不希望注入任何提示词段，把 `narrate` 设为 `false` 即可彻底移除。

**插件会注册工具或污染对话历史吗？**

不会。两个版本从构造上保持无侵入：不注册任何工具、不往模型历史里塞多余消息。DSH 侧三个界面只消费宿主内存中的 `workingActivity` 会话投影，默认不写日志；即使手动为重放型消费端开启 `publish: true`，在 DSH `0.2.x` 上也只写入 `ignorable: true` 的 `plugin:working-activity/status` 记录，模型完全不可见，也不影响会话 resume。

**怎么关闭俏皮文案、彩蛋或自述？**

- **pi 版**：运行 `/activity mode minimal` 一键切极简，`/activity narrate off` 关自述，`/activity narration dim` 或 `hide` 清理聊天区里的原始 `⏵` 行；只想关某一项（比如彩虹彩蛋）用 `/activity feature rareEggs off`。
- **DSH 版**：在 profile 的 `working-activity` 配置行里设 `mode: minimal`、`phrases: false`、`narrate: false`，或单独关闭对应 `features` 开关。

**同时用 `dsh-tui` 时，上下文徽章会重复显示吗？**

`dsh-tui` 已内置并自动挂载 `dsh-working-activity`（固定 `publish: false`），不用向同一 profile 重复安装本包。如果 `dsh-tui` 自身的状态栏已经展示了上下文占用，可以把 `working-activity` 配置中的 `features.context` 设为 `false`（或在 `dsh-tui` 的设置中关闭对应项），避免状态行里重复出现 `ctx XX%`。

**会联网采集数据或写哪些本地文件？**

零遥测、零网络请求，所有文案与状态都在本地计算。pi 版只读写 `~/.pi/agent/working-activity.json`（开启 `debugLog` 时另写上限 512KB 的 `~/.pi/agent/working-activity-debug.log`）；DSH 版仅读宿主 profile 配置与可选 `~/.dsh-tui/lang.json`（开启 `debugLog` 时写 `~/.dsh-tui/working-activity-debug.log` 或 `DSH_WORKING_ACTIVITY_DEBUG_LOG` 指定路径）。

</details>

## 目录

| 路径 | 内容 |
| --- | --- |
| [`extensions/`](extensions/) | pi 版唯一源码（`extensions/index.ts`，无构建直接加载） |
| [`tests/`](tests/) | pi 版测试套件 |
| [`package.json`](package.json) | pi 版包清单（发布 `pi-working-activity`） |
| [`packages/activity/working-activity/`](packages/activity/working-activity/) | DSH 版 Cordis 宿主插件与 Web 客户端 bundle（发布 `dsh-working-activity`） |
| [`packages/activity/working-activity-alpha2-compat/`](packages/activity/working-activity-alpha2-compat/) | 隔离的 DSH `0.1.2-alpha.2` 兼容夹具 |
| [`packages/activity/working-activity-rc2-compat/`](packages/activity/working-activity-rc2-compat/) | 隔离的 DSH `0.2.1-rc.2` 兼容夹具（peer 覆盖 `0.2.0-rc.2`） |
| [`packages/activity/working-activity-rc5-compat/`](packages/activity/working-activity-rc5-compat/) | 隔离的 DSH `0.2.2-rc.5`（npm `latest`）兼容夹具 |
| [`docs/`](docs/) | [DSH 完整文档](docs/dsh-working-activity.md)、[桌面 GUI 兼容性核查](docs/gui-compatibility.md)、[0.1.7-rc.2 宿主审计](docs/host-shape-audit-0.1.7-rc.2.md)与展示素材（`docs/assets/`） |
| [`patches/webui-working-activity.patch`](patches/webui-working-activity.patch) | 历史 DSH `0.1.0-rc.6` Web runtime 补丁（已退役，仅留存参考） |

## 本地开发与验证

**pi 版**（需要 Node.js `>= 22.19.0`，对齐 PI `1.8.0`；无构建步骤，`extensions/index.ts` 即发布源码）：

```sh
npm run check       # 语法/类型检查（npm run typecheck 别名）
npm run typecheck   # TypeScript 类型检查
npm test            # 测试套件（全部定时器干净退出，无需 --test-force-exit）
```

**DSH 版**（主开发图钉在 DSH `0.3.0-rc.1`（npm dist-tag `next`）、Cordis `4.2.0`、Schemastery `3.20.0` 与冻结包 `@deepseek-ai/dsh-invariants@0.2.0-rc.2`；npm `latest` 的 `0.2.2-rc.5` 由 `test:rc5` 夹具覆盖）：

```sh
cd packages/activity/working-activity
pnpm install --frozen-lockfile
pnpm run build               # host tsc + client tsc -> lib/types/
pnpm run build:client        # 浏览器 bundle -> lib/client.js
pnpm test                    # 单元 + Host 集成测试（vitest）
pnpm run verify:deps         # manifest 依赖与 12 项 optional peer 门禁
pnpm run verify:lockfiles    # lockfile 一致性门禁
pnpm run verify:host-vocabulary
pnpm run verify:registration # split-tree 校验器注册门禁
pnpm run verify:client-bundle
pnpm run verify:gui          # 桌面 GUI 契约（GUI 检出不存在时仅跑插件自检）
pnpm run prepublishOnly      # 一次跑完全部发布门禁
pnpm run test:alpha2         # 隔离的 0.1.2-alpha.2 兼容夹具
pnpm run test:rc2            # 隔离的 0.2.1-rc.2 兼容夹具
pnpm run test:rc5            # 隔离的 0.2.2-rc.5 兼容夹具（npm latest）
```

## 许可证与声明

- 根仓库文档与 pi 版扩展（`pi-working-activity`）：[MIT](LICENSE)。
- DSH 插件包（`packages/activity/working-activity/`，`dsh-working-activity`）：[BSD-3-Clause](packages/activity/working-activity/LICENSE)，详见其 [`package.json`](packages/activity/working-activity/package.json)。

<br>

<p align="center"><sub>working-activity 是 chimney（<a href="https://github.com/ccch1mneyyy">@ccch1mneyyy</a>）维护的社区开源项目，与 DeepSeek 无关联，也不代表 DeepSeek。</sub></p>
