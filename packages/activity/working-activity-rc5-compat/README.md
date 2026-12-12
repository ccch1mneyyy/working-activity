# DSH 0.2.2-rc.5 compatibility fixture

This private fixture runs the `dsh-working-activity` Host integration against
the published DSH `0.2.2-rc.5` package graph, the line npm `latest` still
installs (`@deepseek-ai/cordis@4.1.0`, `@deepseek-ai/schemastery@3.19.0`, and
every pinned `@deepseek-ai/dsh-*` at exactly `0.2.2-rc.5`). It is never
published.

Deliberate pins and differences from `../working-activity-rc2-compat`:

- `@deepseek-ai/dsh-invariants` is not pinned here. The plugin's optional peer
  is auto-installed at `0.2.0-rc.2` (frozen; there is no newer release), and
  that package still declares a `~4.0.4` cordis peer. `pnpm-workspace.yaml`
  uses `peerDependencyRules.allowedVersions` to admit cordis `4.1.0` for that
  one edge only, so every other peer stays strict.
- `dsh-agent-loop-testkit@0.2.2-rc.5` imports `@deepseek-ai/dsh-fs-local` and
  `@deepseek-ai/dsh-working-directory`; both are pinned here at `0.2.2-rc.5`
  because the package declares them as peers even when the fixture does not
  mount them.
- Only the real-Host integration spec runs here. `projection-spike.spec.ts` is
  omitted: it probes the 0.2.1-rc.2 registration API, where `register()`
  returned a disposer, while 0.2.2 returns a `ProjectionHandle` promise.
- The scripted tool is built with `defineTool`, because 0.2.2 dropped the
  0.2.1 `defineContentToolFixture` helper.

It is isolated on every side: it does not share the main package's
`0.3.0-alpha.1` Host/Web development graph, and it is a separate tree from
`../working-activity-rc2-compat` (`0.2.1-rc.2`) and
`../working-activity-alpha2-compat` (`0.1.2-alpha.2`). The fixtures exist so
every supported corridor can be tested in one checkout without any one
dependency pin leaking into another.

The fixture consumes `dsh-working-activity` as an *injected* copy of
`../working-activity`, so the parent package must be BUILT first — the injected
copy resolves `lib/types/index.js`, not `src/`. pnpm materializes that copy as
hard links into this fixture's `node_modules`, and a rebuild replaces the
parent's `lib/` files with new inodes, so the fixture keeps the OLD build until
it is reinstalled. Re-run `install` (not just `build`) after every parent
rebuild:

```console
# from ../working-activity
pnpm run build
pnpm --dir ../working-activity-rc5-compat install --strict-peer-dependencies
pnpm --dir ../working-activity-rc5-compat test
```

`pnpm run test:rc5` in `../working-activity` runs the same three steps (with
`--frozen-lockfile`). CI runs it in the `rc5-compat` job, followed by the Host
vocabulary gate on this tree:

```console
# from ../working-activity
node scripts/verify-host-vocabulary.mjs --tree ../working-activity-rc5-compat
```

What `integration.spec.ts` covers (16 cases):

- **Scope probe** — whether `agent/assistant-stream` frames reach a listener
  registered by a plugin mounted through `ctx.plugin(...)`, and how many reach a
  root-level listener, during one scripted tool turn. The frames are asserted
  against the 0.2.x `start` / dense `chunk`* / `end` contract: attempt id and
  monotone revision on every frame, chunk `index`/`time`/`chunk` payloads, and a
  terminal `end.index` equal to the chunk count. No durable `assistant/chunk`
  event is written.
- **P0 regression guard** — the tool phase must settle before `turn/end`, and
  the final `done` snapshot must count the tool. These cases were RED for
  `dsh-working-activity@0.4.0` (the tracker read
  `message.content[0].toolCallId`; this host writes `message.source.callId`),
  and they stay as the regression guard. A wire measurement pins where the real
  host puts the call id on `tool/result` (`message.source.callId` and
  `message.toolCallId`).
- **Publish sink and live line** — `publish: true` writes ignorable
  `plugin:working-activity/status` records (outside the released event catalog,
  never in derived model history) and no legacy `activity/status` row; the
  `thinking` phase and the `⏵` narration come from live stream frames; the
  plugin's system-prompt narration section is still injected.
- **Projection transport** — the `workingActivity` projection registers on this
  line, folds a real turn, and pushes the same value through `snapshot()` and
  `onChanged`; the model's `⏵` narration reaches the pushed value.
- **Session seams** — `session.events` is gone (asserted absent), the
  `snapshotEvents()` read agrees with the post-commit `session/event` feed, and
  `appendPluginRecord` / `pluginRecordOf` round-trip an ignorable `plugin:`
  record (the `plugin:` type grammar is enforced at append). The 0.2.1
  vocabulary (`assistant/attempt`, `job/registered`, `job/settled`,
  `working-directory/change`) is present; `assistant/chunk` is not.
- **Fixture honesty** — `fixtures.ts` carries one modern and one legacy
  `tool/result` payload plus modern assistant-stream frames, and the assertions
  over their key paths keep the two wire generations from being mixed into a
  "support both" edit.
