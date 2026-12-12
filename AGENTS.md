# working-activity 项目规则

## 用途
"工作状态行"扩展的开源仓库,一个仓库维护两个平台适配:
- **pi 版**:源码 `extensions/index.ts`(无构建,pi 直接加载 TS),发布 npm 包 `pi-working-activity` 供 `pi install npm:pi-working-activity`
- **DSH 版**:插件在 `packages/activity/working-activity/`(cordis 宿主插件 + `src/client/` Web slot 插件),发布 npm 包 `dsh-working-activity` 供 `dsh plugin --profile <p> add dsh-working-activity`

## pi 版开发约定
- 唯一源码:`extensions/index.ts`(无构建,pi 直接加载 TS)
- 本机活动副本:`~/.pi/agent/extensions/working-activity.ts`(Windows 为 `%USERPROFILE%\.pi\agent\extensions\working-activity.ts`),改完同步 + `/reload`
- 校验与测试:根目录 `npm run typecheck` 与 `npm test`(`node --experimental-strip-types`)
- 调试:`working-activity.json` 里 `debugLog: true`

## DSH 版开发约定
- 插件源码:`packages/activity/working-activity/src/`(host 插件)+ `src/client/`(Web slot 插件)
- 构建:`cd packages/activity/working-activity && pnpm install --frozen-lockfile && pnpm run build`(`build:client` 出浏览器 bundle `lib/client.js`)
- 测试与门禁:
  - 主测试套件:`pnpm test`(vitest,主开发图钉在已发布到 npm 的官方 `@deepseek-ai/dsh-*@0.3.0-alpha.1`(npm dist-tag `alpha`)、`@deepseek-ai/cordis@4.2.0-alpha.4`、`@deepseek-ai/schemastery@3.20.0-alpha.4`,冻结包 `@deepseek-ai/dsh-invariants@0.2.0-rc.2`,无需源码 workspace)
  - 发布与契约门禁:`pnpm run verify:deps` / `verify:lockfiles` / `verify:host-vocabulary` / `verify:registration` / `verify:client-bundle` / `verify:gui`(或一次跑完 `pnpm run prepublishOnly`)
  - 兼容走廊夹具:`pnpm run test:alpha2`(`0.1.2-alpha.2`)、`pnpm run test:rc2`(`0.2.1-rc.2`)与 `pnpm run test:rc5`(`0.2.2-rc.5`,npm `latest`)
- 自挂载 bundle:`cordis.patch.yml`,`dsh plugin add` 自动装配,无需手动挂载;全部 12 项框架 peer 均在 `peerDependenciesMeta` 标为 `optional: true`
- 历史补丁:`patches/webui-working-activity.patch` 仅适用于旧版 DSH `0.1.0-rc.6`(已退役,保留作历史参考);DSH `0.2.x` Web UI 与桌面 GUI 直接消费 `workingActivity` 会话投影,无需 runtime 补丁
- 完整文档:`docs/dsh-working-activity.md` 与 `docs/gui-compatibility.md`

## 文案
- 开源文案(README + 状态栏短语池)优先用 **DeepSeek 官方 V4 Pro** 生成
- 生成脚本:`.local/gen-with-ds.cjs` / `.local/gen-phrases.cjs` / `.local/apply-phrases.cjs`(不入库)
- 输出缓存:`.local/ds-gen/`(不入库)
- 风格:短、口语、俏皮、有活人感;游戏梗仅 rare 池;允许 deadpan 英文

## 发布
- 两个包都经 GitHub Actions 的 `publish.yml` 用 npm 可信发布(OIDC)上传,不用令牌也不用一次性验证码:`gh workflow run publish.yml -f package=<包名>`;仍然只在被要求时发布
- pi 版:semver 功能 minor,修 bug patch;发布前 `npm view pi-working-activity` 确认包名;工作流在**仓库根目录**跑 typecheck、test 后 `npm publish`
- DSH 版:工作流在 `packages/activity/working-activity/` 内跑 test 与 `prepublishOnly` 门禁后 `npm publish`;发版前确认 `package.json` 的 version 与 repository 指向本仓库
- 可信发布关系每个包登记一次:`npm trust github <包名> --file publish.yml --repo ccch1mneyyy/working-activity --env npm --allow-publish`(需要 npm 11.10+,账号已开两步验证)。发布作业绑定只允许 `main` 部署的 `npm` 环境,未合并的分支即使手动触发也发不了包
- **两个 npm 包名不要改**:`pi-working-activity` 被 pi 用户直接安装,`dsh-working-activity` 被 dsh-cc-tui 依赖
