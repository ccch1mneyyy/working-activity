import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { after, beforeEach } from "node:test";

import { initTheme } from "@earendil-works/pi-coding-agent";
import workingActivity, { __testing } from "../extensions/index.ts";

initTheme("dark");

const stripAnsi = (text: string) => __testing.stripTerminal(text);

// Isolate agent config/log directory so tests never mutate the host user's ~/.pi/agent/
const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "pi-working-activity-test-"));
const ORIG_AGENT_DIR = process.env.PI_CODING_AGENT_DIR;
const ORIG_PI_LANG = process.env.PI_LANG;
let testSeq = 0;

function freshAgentDir(initialConfig?: Record<string, unknown>): string {
	const dir = path.join(TEST_ROOT, `case-${++testSeq}`);
	fs.mkdirSync(dir, { recursive: true });
	process.env.PI_CODING_AGENT_DIR = dir;
	if (initialConfig) {
		fs.writeFileSync(path.join(dir, "working-activity.json"), JSON.stringify(initialConfig, null, 2), "utf8");
	}
	return dir;
}

beforeEach(() => {
	// Pin default test language to zh so CI runners (LANG=C.UTF-8) and zh hosts behave identically
	process.env.PI_LANG = "zh";
	freshAgentDir();
});

after(() => {
	if (ORIG_AGENT_DIR === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = ORIG_AGENT_DIR;
	if (ORIG_PI_LANG === undefined) delete process.env.PI_LANG;
	else process.env.PI_LANG = ORIG_PI_LANG;
	fs.rmSync(TEST_ROOT, { recursive: true, force: true });
});

type ContextOpts = {
	appearance?: "dark" | "light";
	colorMode?: "truecolor" | "256color";
	accentRgb?: [number, number, number] | null;
	cwd?: string;
	terminalCols?: number;
	contextUsage?: () => { tokens: number | null; percent: number | null; contextWindow?: number } | undefined;
	entries?: () => unknown[];
	hasPendingMessages?: () => boolean;
	selectResult?: string | undefined;
};

function createContext(opts: ContextOpts = {}) {
	const statuses: Array<{ key: string; value: string | undefined }> = [];
	const messages: Array<string | undefined> = [];
	const indicators: unknown[] = [];
	const notifications: Array<{ text: string; type?: string }> = [];
	const customOptions: unknown[] = [];
	const selectOptions: unknown[] = [];
	const customMouseResults: unknown[] = [];

	const rgb = opts.accentRgb === undefined ? [80, 160, 220] : opts.accentRgb;
	let fgAccentCalls = 0;
	const theme = {
		name: `mock-${opts.appearance ?? "dark"}-${opts.colorMode ?? "truecolor"}`,
		appearance: opts.appearance ?? "dark",
		getColorMode: () => opts.colorMode ?? "truecolor",
		fg: (color: string, text: string) => {
			if (color === "accent" && text === "█") fgAccentCalls++;
			if (opts.colorMode === "256color" || rgb === null) {
				return `\x1b[38;5;75m${text}\x1b[39m`;
			}
			return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${text}\x1b[39m`;
		},
		bold: (text: string) => text,
	};

	let pending = false;
	const ctx = {
		mode: "tui",
		cwd: opts.cwd ?? TEST_ROOT,
		hasPendingMessages: () => (opts.hasPendingMessages ? opts.hasPendingMessages() : pending),
		sessionManager: {
			getEntries: () => (opts.entries ? opts.entries() : []),
		},
		ui: {
			theme,
			...(opts.terminalCols ? { terminal: { columns: opts.terminalCols } } : {}),
			setStatus: (key: string, value: string | undefined) => statuses.push({ key, value }),
			setWorkingMessage: (value?: string) => messages.push(value),
			setWorkingIndicator: (value?: unknown) => indicators.push(value),
			notify: (text: string, type?: string) => notifications.push({ text, type }),
			select: async (_title: string, _labels: string[], options?: unknown) => {
				selectOptions.push(options);
				return opts.selectResult;
			},
			custom: async (factory: any, options?: unknown) => {
				customOptions.push(options);
				return new Promise((resolve) => {
					const done = (value: unknown) => resolve(value);
					const component = factory({ requestRender() {} }, theme, {}, done);
					component.render(100);
					if (typeof component.handleMouse === "function") {
						customMouseResults.push(
							component.handleMouse({
								type: "wheel",
								button: "none",
								x: 2,
								y: 6,
								screenX: 2,
								screenY: 6,
								width: 100,
								height: 20,
								shift: false,
								alt: false,
								ctrl: false,
								wheelDelta: 1,
							}),
						);
					}
					done(undefined);
				});
			},
		},
		getContextUsage: () =>
			opts.contextUsage ? opts.contextUsage() : { tokens: 12000, percent: 15, contextWindow: 80000 },
	};

	return {
		ctx,
		statuses,
		messages,
		indicators,
		notifications,
		customOptions,
		selectOptions,
		customMouseResults,
		getFgAccentCalls: () => fgAccentCalls,
		setPending: (v: boolean) => {
			pending = v;
		},
	};
}

function createPiHarness() {
	const handlers = new Map<string, Array<(event: any, ctx: any) => unknown>>();
	const commands = new Map<string, { handler: (args: string, ctx: any) => unknown; getArgumentCompletions?: (prefix: string) => any }>();
	const emittedEvents: Array<{ channel: string; payload: unknown }> = [];
	const markdownTransformers: Array<{ fn: (md: string, ctx: any) => string; options?: any }> = [];

	const pi = {
		on(name: string, handler: (event: any, ctx: any) => unknown) {
			const list = handlers.get(name) ?? [];
			list.push(handler);
			handlers.set(name, list);
		},
		registerCommand(name: string, command: any) {
			commands.set(name, command);
		},
		registerMarkdownTransformer(fn: (md: string, ctx: any) => string, options?: any) {
			markdownTransformers.push({ fn, options });
		},
		events: {
			emit(channel: string, payload: unknown) {
				emittedEvents.push({ channel, payload });
			},
		},
	};

	workingActivity(pi as any);

	return {
		emittedEvents,
		markdownTransformers,
		commands,
		async emit(name: string, event: any, ctx: any) {
			let lastResult: unknown;
			for (const handler of handlers.get(name) ?? []) {
				lastResult = await handler(event, ctx);
			}
			return lastResult;
		},
		async command(name: string, args: string, ctx: any) {
			const command = commands.get(name);
			assert.ok(command, `command ${name} should be registered`);
			await command.handler(args, ctx);
		},
		complete(name: string, prefix: string) {
			const command = commands.get(name);
			assert.ok(command?.getArgumentCompletions, `command ${name} should expose getArgumentCompletions`);
			return command!.getArgumentCompletions!(prefix);
		},
		transformMarkdown(markdown: string, messageType = "assistant") {
			return markdownTransformers.reduce(
				(acc, { fn, options }) => {
					if (options?.messageTypes && !options.messageTypes.includes(messageType)) return acc;
					return fn(acc, { messageType, isStreaming: false, availableWidth: 100 });
				},
				markdown,
			);
		},
	};
}

// ─── 1. Shimmer, Theme Appearance, ColorMode & Width ─────────────

test("shimmer preserves UTF-8 emoji graphemes, uses fg-only reset \\x1b[39m, and adapts to light theme", () => {
	const dark = createContext({ appearance: "dark", colorMode: "truecolor", accentRgb: [100, 120, 140] });
	const light = createContext({ appearance: "light", colorMode: "truecolor", accentRgb: [100, 120, 140] });
	const source = "🎄春节 👩‍💻";

	const darkStyled = __testing.shimmer(source, 0, "64788c", dark.ctx as any);
	const lightStyled = __testing.shimmer(source, 0, "64788c", light.ctx as any);

	assert.equal(stripAnsi(darkStyled), source);
	assert.equal(stripAnsi(lightStyled), source);
	assert.equal(Buffer.from(darkStyled, "utf8").toString("utf8").includes("\uFFFD"), false);
	assert.equal(darkStyled.includes("\x1b[0m"), false, "shimmer must not clobber background with \\x1b[0m");
	assert.equal(darkStyled.includes("\x1b[39m"), true, "shimmer must use fg-only reset \\x1b[39m");
	assert.equal(lightStyled.includes("\x1b[0m"), false);
	assert.deepEqual(__testing.splitGraphemes("👩‍💻A"), ["👩‍💻", "A"]);

	// On position 0, dark theme lightens (R > 100), light theme darkens (R < 100)
	const darkFirst = darkStyled.match(/\x1b\[38;2;(\d+);(\d+);(\d+)m/);
	const lightFirst = lightStyled.match(/\x1b\[38;2;(\d+);(\d+);(\d+)m/);
	assert.ok(darkFirst && lightFirst);
	assert.ok(Number(darkFirst[1]) > 100, `dark shimmer should lighten base R=100, got ${darkFirst[1]}`);
	assert.ok(Number(lightFirst[1]) < 100, `light shimmer should darken base R=100, got ${lightFirst[1]}`);
});

test("shimmer and rainbowShimmer fall back cleanly on non-truecolor terminals and never emit \\x1b[0m", () => {
	const tc = createContext({ appearance: "dark", colorMode: "truecolor" });
	const rainbowTc = __testing.rainbowShimmer("SSR!", 4, tc.ctx as any);
	assert.equal(rainbowTc.includes("\x1b[0m"), false, "rainbowShimmer must not emit \\x1b[0m");
	assert.equal(rainbowTc.includes("\x1b[39m") || rainbowTc.includes(";39m"), true);

	const c256 = createContext({ appearance: "dark", colorMode: "256color" });
	const shimmer256 = __testing.shimmer("Thinking", 2, "50a0dc", c256.ctx as any);
	const rainbow256 = __testing.rainbowShimmer("SSR!", 2, c256.ctx as any);
	assert.equal(shimmer256.includes("\x1b[38;2;"), false, "256color shimmer must not emit 24-bit RGB");
	assert.equal(rainbow256.includes("\x1b[38;2;"), false, "256color rainbow must not emit 24-bit RGB");
	assert.ok(stripAnsi(rainbow256).includes("SSR!"));
});

test("short() and budgetWorkingLine() respect CJK terminal column widths", () => {
	// 30 CJK chars = 60 columns; capping to 20 columns must produce <= 20 columns
	const cjk = "中文宽度测试字符串非常长超过了预算显示范围哈哈哈哈哈哈哈哈哈哈";
	const shortened = __testing.short(cjk, 20);
	assert.ok(shortened.endsWith("…"));
	// At most 9-10 CJK chars + 1-col ellipsis
	assert.ok([...shortened].length <= 12);

	const longLine = `\x1b[38;2;80;160;220m${"排查超长日志文件路径和上下文状态信息".repeat(5)}\x1b[39m`;
	const budgeted = __testing.budgetWorkingLine(longLine, 50);
	assert.ok(stripAnsi(budgeted).endsWith("…"));
	assert.ok([...stripAnsi(budgeted)].length < 30);
});

// ─── 2. Progress, asPercent(1), Text-Stream Percent & ETA ────────

test("tool progress fixes asPercent(1)=1%, extracts text-stream %, and toolEtaText guards <1s and formats >60s", () => {
	assert.equal(__testing.asPercent(0), "0%");
	assert.equal(__testing.asPercent(0.42), "42%");
	assert.equal(__testing.asPercent(1), "1%", "integer 1 must mean 1%, NOT 100%");
	assert.equal(__testing.asPercent(100), "100%");
	assert.equal(__testing.asPercent(101), null);

	assert.equal(__testing.extractToolProgress({ details: { percent: 0.42 } }), "42%");
	assert.equal(__testing.extractToolProgress({ details: { percent: 1 } }), "1%");
	assert.equal(__testing.extractToolProgress({ details: { progress: { current: 3, total: 4 } } }), "75%");
	assert.equal(__testing.extractToolProgress({ content: [{ type: "text", text: "download 63.2%" }] }), "63%");
	assert.equal(__testing.extractToolProgress({ content: [{ type: "text", text: "下载 模型分片" }] }), "下载 模型分片");
	assert.equal(__testing.extractToolProgress({ content: [{ type: "text", text: "ordinary output" }] }), null);

	// extractToolPercent also parses text-stream %
	assert.equal(__testing.extractToolPercent({ content: [{ type: "text", text: "\x1b[32mdownload 42%\x1b[0m" }] }), 42);
	assert.equal(__testing.extractToolPercent({ details: { percent: 1 } }), 1);

	// ETA guards <1s and uses fmtTime for >60s
	const now = 100_000;
	assert.equal(__testing.toolEtaText({ percent: 50, startedAt: now - 500, pausedMs: 0 }, "zh", now), "");
	// 10% done in 41.33s -> ~372s remaining -> 6m12s (not raw 372s)
	const etaZh = __testing.toolEtaText({ percent: 10, startedAt: now - 41_333, pausedMs: 0 }, "zh", now);
	assert.equal(etaZh, " · 还剩~6m12s");
	const etaEn = __testing.toolEtaText({ percent: 10, startedAt: now - 41_333, pausedMs: 0 }, "en", now);
	assert.equal(etaEn, " · ~6m12s left");
});

// ─── 3. Issue #12 Complete Narration Extraction + Multi-Turn + Markdown Transformer ──

test("extractNarration handles line-start, consecutive ⏵, boundaries, dotted identifiers, CJK->EN leakage, ANSI, width cap", () => {
	// Line-start required (inline prose ⏵ ignored)
	assert.deepEqual(__testing.extractNarrationState("我会在输出里用 ⏵ 标记进度"), { hasMarker: false, status: null });

	// Consecutive same-line ⏵ takes latest
	assert.equal(__testing.extractNarration("⏵ 读取方案与仓库现状⏵ 并行核验关键假设"), "并行核验关键假设");

	// Marker-only / whitespace delta returns hasMarker:true, status:null (never resurrects earlier narration)
	assert.deepEqual(__testing.extractNarrationState("⏵ 读取方案\n⏵   "), { hasMarker: true, status: null });
	assert.deepEqual(__testing.extractNarrationState("⏵"), { hasMarker: true, status: null });

	// Preserves dotted identifiers, paths, and versions (including dotted-numeric filenames)
	assert.equal(__testing.extractNarration("⏵ 检查 foo.ts 和 v1.8.0 与 0.1.7-rc.2 配置"), "检查 foo.ts 和 v1.8.0 与 0.1.7-rc.2 配置");
	assert.equal(__testing.extractNarration("⏵ 阅读 README.MD 和 agent.ctx"), "阅读 README.MD 和 agent.ctx");
	assert.equal(__testing.extractNarration("⏵ Reading test.1.ts"), "Reading test.1.ts");
	assert.equal(__testing.extractNarration("⏵ Reading test.12.ts and test.1.2.ts"), "Reading test.12.ts and test.1.2.ts");
	assert.equal(__testing.extractNarration("⏵ Checking foo.ID and 0.2.3-alpha.4"), "Checking foo.ID and 0.2.3-alpha.4");

	// Cuts cleanly at sentence/clause & markdown boundaries (including .I will / .I$)
	assert.equal(__testing.extractNarration("⏵ 检查完毕.**接下来开始修复**"), "检查完毕");
	assert.equal(__testing.extractNarration("⏵ 检查配置.`package.json` 内容"), "检查配置");
	assert.equal(__testing.extractNarration("⏵ 检查完毕.1. 先跑测试"), "检查完毕");
	assert.equal(__testing.extractNarration("⏵ 检查完毕.12. 先跑测试"), "检查完毕");
	assert.equal(__testing.extractNarration("⏵ Checking config.I'll read the file next"), "Checking config");
	assert.equal(__testing.extractNarration("⏵ Checking parser.I will verify"), "Checking parser");
	assert.equal(__testing.extractNarration("⏵ Checking parser.I"), "Checking parser");
	assert.equal(__testing.extractNarration("⏵ Checking config.The suite is red"), "Checking config");

	// CJK -> English no-punctuation prose leakage
	assert.equal(
		__testing.extractNarration("⏵ 开始实施 #412 修复，先建任务清单再细读改动点Let me re-read the files first"),
		"开始实施 #412 修复，先建任务清单再细读改动点",
	);
	assert.equal(
		__testing.extractNarration("⏵ 核验变更点I'll inspect the diff"),
		"核验变更点",
	);
	// Technical English inside Chinese narration stays intact
	assert.equal(
		__testing.extractNarration("⏵ 检查 GitHub PR 和 TypeScript 类型"),
		"检查 GitHub PR 和 TypeScript 类型",
	);

	// Strips OSC / CSI / control chars
	assert.equal(
		__testing.extractNarration("⏵ \x1b]0;evil\x07\x1b[31m修测试\x1b[0m\t细节\x07"),
		"修测试 细节",
	);

	// Caps display width <= 80 columns
	const overlong = `⏵ ${"超长状态说明文字".repeat(12)}`;
	const capped = __testing.extractNarration(overlong);
	assert.ok(capped && capped.length <= 40, `expected <= 40 CJK chars (80 cols), got ${capped?.length}`);

	// trimStreamBuffer preserves newline boundaries so inline ⏵ never becomes line-start
	const huge = `${"a".repeat(1990)} inline ⏵ not-a-marker\nnext line`;
	const trimmed = __testing.trimStreamBuffer(huge, 2000);
	assert.equal(trimmed, "next line");
	const hugeSingleLine = `${"prose ".repeat(400)}inline ⏵ nope`;
	const trimmedSingle = __testing.trimStreamBuffer(hugeSingleLine, 2000);
	assert.equal(__testing.extractNarration(trimmedSingle), null);
});

test("multi-turn message_update resets recentText on turn_start & message_start and honors narrate:false", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "base", systemPromptOptions: { sections: {} }, prompt: "go" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("turn_start", { turnIndex: 0, timestamp: 1 }, ctx);
	await harness.emit("message_start", { message: { role: "assistant" } }, ctx);

	// Turn 1 emits narration without trailing newline
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "⏵ 读取方案与仓库现状" },
	}, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /读取方案与仓库现状/);

	// Turn 2 starts -> clears recentText and narratedStatus; plain prose must NEVER resurrect Turn 1!
	await harness.emit("turn_start", { turnIndex: 1, timestamp: 2 }, ctx);
	await harness.emit("message_start", { message: { role: "assistant" } }, ctx);
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "这是第二轮普通回复正文" },
	}, ctx);
	assert.equal(stripAnsi(state.messages.at(-1) ?? "").includes("读取方案与仓库现状"), false, "Turn 1 narration must not resurrect on Turn 2");

	// Turn 3 starts with marker-only delta then text -> updates cleanly
	await harness.emit("turn_start", { turnIndex: 2, timestamp: 3 }, ctx);
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "⏵" },
	}, ctx);
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: " 并行核验关键假设" },
	}, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /并行核验关键假设/);

	// Disable narrate strictly -> skips both prompt injection AND ⏵ parsing
	await harness.command("activity", "narrate off", ctx);
	const sections: Record<string, string> = { working_activity: "stale" };
	const res = await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "base", systemPromptOptions: { sections }, prompt: "go" }, ctx);
	assert.equal(res, undefined);
	assert.equal("working_activity" in sections, false);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "⏵ 不应被解析" },
	}, ctx);
	assert.equal(stripAnsi(state.messages.at(-1) ?? "").includes("不应被解析"), false);

	await harness.emit("session_shutdown", {}, ctx);
});

test("registerMarkdownTransformer supports show/dim/hide narrationDisplay while preserving code blocks", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;
	assert.equal(harness.markdownTransformers.length, 1);

	const sample = [
		"⏵ 查一下报错原因",
		"这里发现了一个边界问题：",
		"```md",
		"⏵ 代码块里的示例不能删",
		"```",
	].join("\n");

	// Default is "show"
	assert.equal(harness.transformMarkdown(sample), sample);

	// Switch to "dim"
	await harness.command("activity", "narration dim", ctx);
	const dimmed = harness.transformMarkdown(sample);
	assert.ok(dimmed.startsWith("> ⏵ 查一下报错原因\n\n这里发现了一个边界问题："));
	assert.ok(dimmed.includes("```md\n⏵ 代码块里的示例不能删\n```"));

	// Switch to "hide"
	await harness.command("activity", "narration hide", ctx);
	const hidden = harness.transformMarkdown(sample);
	assert.equal(hidden.includes("查一下报错原因"), false);
	assert.ok(hidden.startsWith("这里发现了一个边界问题："));
	assert.ok(hidden.includes("```md\n⏵ 代码块里的示例不能删\n```"));

	// User messages are untouched
	assert.equal(harness.transformMarkdown("⏵ user text", "user"), "⏵ user text");
});

// ─── 4. Cache-Safe before_agent_start & Lifecycle Events ─────────

test("before_agent_start is prompt-cache-safe with sections and falls back cleanly on older PI", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	// PI 1.8+ path: mutates sections.working_activity and returns undefined
	const sections: Record<string, string> = {};
	const res1 = await harness.emit("before_agent_start", {
		messageType: "custom",
		systemPrompt: "base prompt",
		systemPromptOptions: { sections },
		message: { customType: "trigger", content: "hi", display: true },
	}, ctx);
	assert.equal(res1, undefined, "cache-safe sections path must return undefined (not forceSystemPrompt)");
	assert.ok(sections.working_activity?.includes("⏵"));

	// Older PI fallback (no sections object): returns { systemPrompt }
	const res2 = await harness.emit("before_agent_start", {
		systemPrompt: "legacy base",
		systemPromptOptions: {},
		prompt: "hi",
	}, ctx);
	assert.ok(res2 && typeof (res2 as any).systemPrompt === "string");
	assert.ok((res2 as any).systemPrompt.startsWith("legacy base\n\n"));
	assert.ok((res2 as any).systemPrompt.includes("⏵"));

	await harness.emit("session_shutdown", {}, ctx);
});

test("agent_end & agent_settled clear working message/events and honor early event.aborted", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "abort me" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	assert.ok(state.messages.at(-1), "should have an active working message");

	// agent_end with NO assistant message (early abort before any LLM response)
	await harness.emit("agent_end", { messages: [] }, ctx);
	assert.equal(state.messages.at(-1), undefined, "agent_end must clear working message");
	assert.deepEqual(harness.emittedEvents.at(-1), { channel: "working-activity:status", payload: { text: null } });

	// agent_settled carries event.aborted = true
	await harness.emit("agent_settled", { aborted: true }, ctx);
	await new Promise((r) => setTimeout(r, 90));
	const lastStatus = [...state.statuses].reverse().find((s) => s.value)?.value ?? "";
	assert.match(stripAnsi(lastStatus), /好，停了/);
	assert.equal(stripAnsi(lastStatus).includes("✓"), false, "aborted run must never flash ✓");

	await harness.emit("session_shutdown", {}, ctx);
});

test("model_select ignores restore, thinking_level_select quips on change, session_start resets contextWarnPct", async () => {
	const harness = createPiHarness();
	let pct: number | null = 92;
	const state = createContext({ contextUsage: () => ({ tokens: 73600, percent: pct, contextWindow: 80000 }) });
	const ctx = state.ctx as any;

	// Trigger high context warning
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "hi" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /⚠ 上下文92%/);

	// New session with low context -> session_start must clear stale contextWarnPct
	pct = 10;
	await harness.emit("session_start", { reason: "new" }, ctx);
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "hi2" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	assert.equal(stripAnsi(state.messages.at(-1) ?? "").includes("上下文92%"), false);

	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);

	// model_select restore is ignored
	const beforeStatuses = state.statuses.length;
	await harness.emit("model_select", { model: { provider: "anthropic", id: "claude-sonnet" }, previousModel: undefined, source: "restore" }, ctx);
	assert.equal(state.statuses.length, beforeStatuses, "model_select restore must not flash quip");

	// interactive model_select shows quip
	await harness.emit("model_select", { model: { provider: "anthropic", id: "claude-opus" }, previousModel: undefined, source: "set" }, ctx);
	assert.equal(state.statuses.at(-1)?.key, "working-activity-model");

	// thinking_level_select skips unchanged, shows quip on change
	const countAfterModel = state.statuses.length;
	await harness.emit("thinking_level_select", { level: "high", previousLevel: "high" }, ctx);
	assert.equal(state.statuses.length, countAfterModel);
	await harness.emit("thinking_level_select", { level: "high", previousLevel: "medium" }, ctx);
	assert.equal(state.statuses.at(-1)?.key, "working-activity-model");

	await harness.emit("session_shutdown", {}, ctx);
});

test("session_compact preserves tokensBefore when tokensAfter is null, respects minimal mode, and handles session_compact_failed", async () => {
	freshAgentDir({ mode: "minimal" });
	const harness = createPiHarness();
	const state = createContext({ contextUsage: () => ({ tokens: null, percent: null, contextWindow: 80000 }) });
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "compact" }, ctx);
	await harness.emit("agent_start", {}, ctx);

	await harness.emit("session_compact", {
		type: "session_compact",
		compactionEntry: {
			id: "cmp-1",
			tokensBefore: 48000,
			summary: "summary",
			usage: { input: 2000, output: 500, cacheRead: 0, cacheWrite: 0, cost: { total: 0.012 } },
		},
		reason: "overflow",
		willRetry: true,
		fromExtension: false,
	}, ctx);

	await new Promise((r) => setTimeout(r, 90));
	const compactFlash = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	const compactText = stripAnsi(compactFlash);
	assert.match(compactText, /溢出压缩/, "minimal mode should use plain compaction label");
	assert.match(compactText, /48\.0k/, "must preserve tokensBefore even when tokensAfter is null");
	assert.match(compactText, /将重试/);

	// Compaction tokens must also be counted in stats (not just cost!)
	await harness.command("activity", "stats", ctx);
	const statsMsg = state.notifications.at(-1)?.text ?? "";
	assert.match(statsMsg, /\$0\.012/);
	assert.match(statsMsg, /2\.5k/);

	// session_compact_failed (aborted & error)
	await harness.emit("session_compact_failed", { reason: "manual", aborted: true, willRetry: false, fromExtension: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));
	const abortFlash = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	assert.match(stripAnsi(abortFlash), /上下文压缩已取消/);

	await harness.emit("session_compact_failed", { reason: "threshold", aborted: false, errorMessage: "rate limit 429", willRetry: false, fromExtension: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));
	const errFlash = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	assert.match(stripAnsi(errFlash), /上下文压缩失败.*rate limit 429/);

	await harness.emit("session_shutdown", {}, ctx);
});

// ─── 5. UI Prompt Pause, Nested Tools, Monotonic durationMs, Toolcall Streaming ──

test("ui_prompt_start/end pauses timers and surfaces waiting-for-user status in zh & en", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "ask" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("ui_prompt_start", { kind: "confirm", reason: "ui_prompt", title: "Allow bash?" }, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /等待你确认…/);

	// Switch to English and verify English narration prompt, waiting-for-user, and settled summary
	await harness.command("activity", "lang en", ctx);
	await harness.emit("ui_prompt_end", { kind: "confirm", reason: "ui_prompt" }, ctx);
	await harness.emit("ui_prompt_start", { kind: "select", reason: "ui_prompt", title: "Pick option" }, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /Waiting for your input…/);
	// While paused in UI prompt, active time must NOT accumulate across ~250ms
	await harness.command("activity", "stats", ctx);
	const statsBefore = state.notifications.at(-1)?.text ?? "";
	await new Promise((r) => setTimeout(r, 250));
	await harness.command("activity", "stats", ctx);
	const statsAfter = state.notifications.at(-1)?.text ?? "";
	assert.equal(statsAfter, statsBefore, "active time must stay paused during ui_prompt_start..end");
	await harness.emit("ui_prompt_end", { kind: "select", reason: "ui_prompt" }, ctx);

	const enSections: Record<string, string> = {};
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: enSections }, prompt: "en" }, ctx);
	assert.match(enSections.working_activity ?? "", /\[Status line\]/);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("tool_execution_start", { toolCallId: "en-1", toolName: "read", args: { path: "README.md" } }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "en-1", toolName: "read", isError: false, durationMs: 33 }, ctx);
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));
	const enDone = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	assert.match(stripAnsi(enDone), /1 tool/);

	await harness.emit("session_shutdown", {}, ctx);
});

test("nested parentToolCallId calls surface under parent without inflating toolCount or resetting spinner", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "codemode" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	const indicatorsAfterStart = state.indicators.length;

	// Parent codemode tool
	await harness.emit("tool_execution_start", { toolCallId: "cm-1", toolName: "codemode", args: { code: "// batch read\nawait tools.read({ path: 'a.ts' })" } }, ctx);
	assert.equal(state.indicators.length, indicatorsAfterStart, "tool_execution_start must NOT reset indicator frames");

	// Nested call with parentToolCallId
	await harness.emit("tool_execution_start", { toolCallId: "cm-1/1", parentToolCallId: "cm-1", toolName: "read", args: { path: "src/app.ts" } }, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /↳ .*src\/app\.ts/);

	await harness.emit("tool_execution_end", { toolCallId: "cm-1/1", parentToolCallId: "cm-1", toolName: "read", isError: false, durationMs: 42 }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "cm-1", toolName: "codemode", isError: false, durationMs: 87 }, ctx);

	// Settled tool linger displays monotonic durationMs (87ms)
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /✓ .* · 87ms/);

	// Failed tool linger displays ✗ prefix + monotonic durationMs
	await harness.emit("tool_execution_start", { toolCallId: "err-1", toolName: "bash", args: { command: "false" } }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "err-1", toolName: "bash", isError: true, durationMs: 55 }, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /✗ .* · 55ms/);

	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));

	// Only 2 top-level tools counted (cm-1 + err-1, NOT the nested cm-1/1!)
	const completion = [...state.statuses].reverse().find((s) => s.value)?.value ?? "";
	assert.match(stripAnsi(completion), /2 工具/);

	await harness.emit("session_shutdown", {}, ctx);
});

test("toolcall_start/delta exits waiting state immediately, mcpDetail falls through, isGitTool handles cmd/pwsh", async () => {
	// Unit checks for tool matching & fallbacks
	assert.equal(__testing.isGitTool("pwsh", { cmd: "git status" }), true);
	assert.equal(__testing.isGitTool("bash", { cmdline: "git diff" }), true);
	assert.equal(__testing.detailFor("mcp__fs__read_file", { path: "src/index.ts" }), "src/index.ts");
	assert.equal(__testing.detailFor("mcp__web__fetch", { url: "https://example.com" }), "https://example.com");
	assert.equal(__testing.detailFor("tool_search", { query: "calendar" }), "calendar");
	assert.equal(__testing.FALLBACK_ACTIONS_ZH.includes("降级操作"), false);
	assert.equal(__testing.FALLBACK_ACTIONS_ZH.includes("备选方案"), false);
	assert.equal(__testing.FALLBACK_ACTIONS_ZH.includes("退一步"), false);
	assert.equal(__testing.LUNAR_NEW_YEAR_PHRASES_ZH.some((p) => p.includes("龙年")), false);

	// toolcall_start exits waiting state
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "edit" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: {
			type: "toolcall_start",
			contentIndex: 0,
			partial: { content: [{ type: "toolCall", name: "write" }] },
		},
	}, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /write/);

	await harness.emit("session_shutdown", {}, ctx);
});

// ─── 6. Cost/Token Dedup, tool_result.usage & UsageEntry ─────────

test("usage accounting dedups outputTokens, includes tool_result.usage & UsageEntry, and reports active time accurately", async () => {
	const entries: unknown[] = [
		{
			type: "usage",
			id: "usage-ext-1",
			kind: "subagent",
			provider: "anthropic",
			model: "claude-sonnet",
			usage: { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, totalTokens: 1500, cost: { total: 0.01 } },
		},
	];
	const harness = createPiHarness();
	const state = createContext({ entries: () => entries });
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "cost test" }, ctx);
	await harness.emit("agent_start", {}, ctx);

	// Duplicate message_end with same timestamp -> outputTokens must NOT double count
	const dupMsg = {
		role: "assistant",
		timestamp: 1000,
		usage: { input: 5000, output: 2000, cacheRead: 3000, cacheWrite: 1000, reasoning: 500, totalTokens: 11000, cost: { total: 0.031 } },
	};
	await harness.emit("message_end", { message: dupMsg }, ctx);
	await harness.emit("message_end", { message: dupMsg }, ctx);

	// tool_result.usage (e.g. codemode classifier/image)
	await harness.emit("tool_result", {
		toolCallId: "tc-img-1",
		toolName: "codemode",
		isError: false,
		usage: { input: 2000, output: 1000, cacheRead: 0, cacheWrite: 0, totalTokens: 3000, cost: { total: 0.019 } },
	}, ctx);

	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));

	// Settled status tokPart should reflect deduped outputTokens (2000 + 1000 + 500 = 3.5k, NOT 5.5k!)
	const settled = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	assert.match(stripAnsi(settled), /3\.5k tok/);

	// /activity stats total cost = 0.031 + 0.019 + 0.010 = 0.060; total tokens = 11k + 3k + 1.5k = 15.5k
	await harness.command("activity", "stats", ctx);
	const statsNotify = state.notifications.at(-1)?.text ?? "";
	assert.match(statsNotify, /\$0\.06/);
	assert.match(statsNotify, /15\.5k/);
	assert.match(statsNotify, /已活跃 0s/);

	await harness.emit("session_shutdown", {}, ctx);
});

// ─── 7. Render Dedup, Accent Caching & Config Edge Cases ─────────

test("render deduplicates identical emits and caches accentHexOf per theme", async () => {
	freshAgentDir({ mode: "minimal" });
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "dedup" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("tool_execution_start", { toolCallId: "t1", toolName: "read", args: { path: "a.ts" } }, ctx);

	const msgCountBefore = state.messages.length;
	const accentCallsBefore = state.getFgAccentCalls();

	// Wait ~400ms (2+ ticks) with shimmer off and elapsed < 2.5s -> output is identical so zero redundant emits!
	await new Promise((r) => setTimeout(r, 420));
	assert.equal(state.messages.length, msgCountBefore, "identical minimal renders must be deduplicated");
	assert.equal(state.getFgAccentCalls(), accentCallsBefore, "accentHexOf must stay cached per theme across ticks");

	await harness.emit("session_shutdown", {}, ctx);
});

test("contextWarnAt:0 does not disable contextDangerAt, persistConfig sanitizes invalid keys, debugLog caps at 512KB, config import supports spaces", async () => {
	const agentDir = freshAgentDir({
		frames: "moon8",
		contextWarnAt: 0,
		contextDangerAt: 90,
		mode: "typo-invalid" as any,
		customUserExtra: "keep-me",
		debugLog: true,
	});
	const harness = createPiHarness();
	const workDir = path.join(TEST_ROOT, "dir with spaces");
	fs.mkdirSync(workDir, { recursive: true });

	const state = createContext({
		cwd: workDir,
		contextUsage: () => ({ tokens: 74000, percent: 93, contextWindow: 80000 }),
	});
	const ctx = state.ctx as any;

	// contextWarnAt=0 still allows contextDangerAt=90 to alert at 93%
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "warn0" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	assert.match(stripAnsi(state.messages.at(-1) ?? ""), /⚠ 上下文93%/);

	// persistConfig strips invalid known key `mode: "typo-invalid"` while preserving `customUserExtra`
	await harness.command("activity", "tps on", ctx);
	const written = JSON.parse(fs.readFileSync(path.join(agentDir, "working-activity.json"), "utf8"));
	assert.equal(written.mode, undefined, "invalid known key must not survive write-back");
	assert.equal(written.customUserExtra, "keep-me", "unknown custom key must be preserved");

	// Runtime debugLog 512KB cap
	const logPath = path.join(agentDir, "working-activity-debug.log");
	fs.writeFileSync(logPath, "x".repeat(520 * 1024), "utf8");
	for (let i = 0; i < 18; i++) {
		await harness.emit("tool_execution_start", { toolCallId: `d-${i}`, toolName: "read", args: { path: "a.ts" } }, ctx);
		await harness.emit("tool_execution_end", { toolCallId: `d-${i}`, toolName: "read", isError: false, durationMs: 5 }, ctx);
	}
	assert.ok(fs.statSync(logPath).size < 64 * 1024, "debugLog must truncate during runtime writes when exceeding 512KB");

	// /activity config import with spaces + quotes resolved against ctx.cwd
	const importFile = path.join(workDir, "my config file.json");
	fs.writeFileSync(importFile, JSON.stringify({ frames: "braille", lang: "en", narrate: false }), "utf8");
	await harness.command("activity", `config import "my config file.json"`, ctx);
	assert.ok(state.notifications.some((n) => n.text.includes("Config imported") || n.text.includes("配置已导入")));
	const afterImport = JSON.parse(fs.readFileSync(path.join(agentDir, "working-activity.json"), "utf8"));
	assert.equal(afterImport.frames, "braille");
	assert.equal(afterImport.lang, "en");
	assert.equal(afterImport.narrate, false);

	await harness.emit("session_shutdown", {}, ctx);
});

// ─── 8. i18n, Task-Level Elapsed & Queue, Completions, Settings/Select Options, Context HUD ──

test("resolveLang detects env vars, POSIX, Windows Intl fallback, and explicit overrides", () => {
	assert.equal(__testing.resolveLang("en", { LANG: "zh_CN.UTF-8" }, "zh-CN"), "en");
	assert.equal(__testing.resolveLang("zh", { LANG: "en_US.UTF-8" }, "en-US"), "zh");
	assert.equal(__testing.resolveLang("auto", { LC_ALL: "en_US.UTF-8" }, "zh-CN"), "en");
	assert.equal(__testing.resolveLang("auto", { LANG: "C.UTF-8" }, "zh-CN"), "en");
	assert.equal(__testing.resolveLang("auto", { LANG: "POSIX" }, "zh-CN"), "en");
	assert.equal(__testing.resolveLang("auto", {}, "en-US"), "en");
	assert.equal(__testing.resolveLang("auto", {}, "zh-CN"), "zh");
	assert.equal(__testing.resolveLang("auto", {}, ""), "zh");
});

test("queued input badge, optional contextHud, command completions, and blocked/handleMouse UI options", async () => {
	freshAgentDir({ features: { contextHud: true } });
	const harness = createPiHarness();
	const state = createContext({
		contextUsage: () => ({ tokens: 24000, percent: 30, contextWindow: 80000 }),
	});
	const ctx = state.ctx as any;

	// Tab completions for subcommands, frames, feature flags, lang, narration
	const top = harness.complete("activity", "nar");
	assert.deepEqual(top.map((i: any) => i.value), ["narrate", "narration"]);
	const frameItems = harness.complete("activity", "frames moo");
	assert.deepEqual(frameItems.map((i: any) => i.value), ["frames moon", "frames moon8"]);
	const featItems = harness.complete("activity", "feature context");
	assert.deepEqual(featItems.map((i: any) => i.value), ["feature contextHud"]);
	const featState = harness.complete("activity", "feature contextHud o");
	assert.deepEqual(featState.map((i: any) => i.value), ["feature contextHud on", "feature contextHud off"]);
	const langItems = harness.complete("activity", "lang ");
	assert.deepEqual(langItems.map((i: any) => i.value), ["lang auto", "lang zh", "lang en"]);

	// Settings panel passes OSC 7501 blocked option & delegates handleMouse; select passes blockedKind
	await harness.command("activity", "settings", ctx);
	assert.deepEqual((state.customOptions.at(-1) as any)?.blocked?.kind, "question");
	assert.equal(state.customMouseResults.length, 1);

	await harness.command("activity", "", ctx);
	assert.deepEqual(state.selectOptions.at(-1), { blockedKind: "question" });

	// Doctor succeeds cleanly
	await harness.command("activity", "doctor", ctx);
	assert.equal(state.notifications.some((n) => n.text.startsWith("Activity Doctor\n")), true);

	// Queue badge + subtle ctx HUD + task-level tool aggregation across followUp interjection
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "task 1" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("input", { text: "also check tests", source: "interactive", streamingBehavior: "followUp" }, ctx);
	state.setPending(true);
	await harness.emit("tool_execution_start", { toolCallId: "q1", toolName: "read", args: { path: "a.ts" } }, ctx);
	const line = stripAnsi(state.messages.at(-1) ?? "");
	assert.match(line, /\+1 排队/);
	assert.match(line, /ctx 30%/);
	await harness.emit("tool_execution_end", { toolCallId: "q1", toolName: "read", isError: false, durationMs: 50 }, ctx);
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);

	// Follow-up turn starts while task is still open
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "also check tests" }, ctx);
	state.setPending(false);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("tool_execution_start", { toolCallId: "q2", toolName: "bash", args: { command: "npm test" } }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "q2", toolName: "bash", isError: false, durationMs: 90 }, ctx);
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));

	const completion = [...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "";
	assert.match(stripAnsi(completion), /2 工具/, "task-level tool count should aggregate across follow-up interjection");

	await harness.emit("session_shutdown", {}, ctx);
});

// ─── 9. Baseline Preserved Checks (fmtCost, fmtTokens, retry totals, thresholds) ──

test("danger threshold never remains below warning threshold when both are active", () => {
	assert.deepEqual(
		__testing.normalizeThresholds({ frames: "moon", contextWarnAt: 96, contextDangerAt: 90 }),
		{ frames: "moon", contextWarnAt: 96, contextDangerAt: 96 },
	);
	assert.deepEqual(
		__testing.normalizeThresholds({ frames: "moon", contextWarnAt: 0, contextDangerAt: 90 }),
		{ frames: "moon", contextWarnAt: 0, contextDangerAt: 90 },
	);
});

test("completion waits for agent_settled and preserves retry tool totals", async () => {
	const harness = createPiHarness();
	const state = createContext();
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "base", systemPromptOptions: { sections: {} }, prompt: "test" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("tool_execution_start", { toolCallId: "a", toolName: "read", args: { path: "a.ts" } }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "a", toolName: "read", isError: false, durationMs: 60 }, ctx);
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "error" }] }, ctx);

	await new Promise((r) => setTimeout(r, 80));
	assert.equal(state.statuses.some(({ value }) => value && stripAnsi(value).includes("✓")), false);

	await harness.emit("agent_start", {}, ctx);
	await harness.emit("tool_execution_start", { toolCallId: "b", toolName: "bash", args: { command: "npm test" } }, ctx);
	await harness.emit("tool_execution_end", { toolCallId: "b", toolName: "bash", isError: false, durationMs: 120 }, ctx);
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);

	await new Promise((r) => setTimeout(r, 90));
	const completion = [...state.statuses].reverse().find(({ value }) => value)?.value ?? "";
	assert.match(stripAnsi(completion), /✓/);
	assert.match(stripAnsi(completion), /2 工具/);

	await harness.emit("session_shutdown", {}, ctx);
	assert.equal(state.indicators.at(-1), undefined);
	assert.equal(state.messages.at(-1), undefined);
});

test("fmtCost, fmtTokens, and fmtDuration format values accurately", () => {
	assert.equal(__testing.fmtCost(0), "$0");
	assert.equal(__testing.fmtCost(0.00001), "$0.00001");
	assert.equal(__testing.fmtCost(0.005), "$0.0050");
	assert.equal(__testing.fmtCost(0.042), "$0.042");
	assert.equal(__testing.fmtCost(0.087), "$0.087");
	assert.equal(__testing.fmtCost(1.5), "$1.50");
	assert.equal(__testing.fmtCost(42), "$42.00");

	assert.equal(__testing.fmtTokens(0), "0");
	assert.equal(__testing.fmtTokens(42), "42");
	assert.equal(__testing.fmtTokens(1000), "1.0k");
	assert.equal(__testing.fmtTokens(12300), "12.3k");
	assert.equal(__testing.fmtTokens(2000000), "2.0M");

	assert.equal(__testing.fmtDuration(0), "0ms");
	assert.equal(__testing.fmtDuration(87.9), "87ms");
	assert.equal(__testing.fmtDuration(1000), "1s");
	assert.equal(__testing.fmtDuration(83_000), "1m23s");
});

// ─── 10. Review Regression Fixes (Task Reset, Localized Config Error, Unkeyed Usage Dedup) ──

test("agent_settled with aborted:true while hasPendingMessages() is true resets task state cleanly", async () => {
	const origNow = Date.now;
	let fakeNow = 1_000_000;
	Date.now = () => fakeNow;
	try {
		const harness = createPiHarness();
		const state = createContext();
		const ctx = state.ctx as any;

		// Run 1: 2 tools, 5s elapsed, user queues a followUp, then aborts while hasPendingMessages() is still true
		await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "run 1" }, ctx);
		await harness.emit("agent_start", {}, ctx);
		await harness.emit("tool_execution_start", { toolCallId: "ab-1", toolName: "read", args: { path: "a.ts" } }, ctx);
		fakeNow += 2_000;
		await harness.emit("tool_execution_end", { toolCallId: "ab-1", toolName: "read", isError: false, durationMs: 2_000 }, ctx);
		await harness.emit("tool_execution_start", { toolCallId: "ab-2", toolName: "bash", args: { command: "npm test" } }, ctx);
		fakeNow += 3_000;
		await harness.emit("tool_execution_end", { toolCallId: "ab-2", toolName: "bash", isError: false, durationMs: 3_000 }, ctx);
		await harness.emit("input", { text: "queued before abort", source: "interactive", streamingBehavior: "followUp" }, ctx);
		state.setPending(true);
		await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] }, ctx);
		await harness.emit("agent_settled", { aborted: true }, ctx);

		// 30s later: Run 2 starts fresh with 1 tool and 1s duration
		fakeNow += 30_000;
		state.setPending(false);
		const notifCountBefore = state.notifications.length;
		await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "run 2" }, ctx);
		await harness.emit("agent_start", {}, ctx);
		await harness.emit("tool_execution_start", { toolCallId: "ab-3", toolName: "read", args: { path: "b.ts" } }, ctx);
		const activeLine = stripAnsi(state.messages.at(-1) ?? "");
		assert.equal(activeLine.includes("排队"), false, "aborted task must clear stale queuedInputs");
		fakeNow += 1_000;
		await harness.emit("tool_execution_end", { toolCallId: "ab-3", toolName: "read", isError: false, durationMs: 1_000 }, ctx);
		await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
		await harness.emit("agent_settled", { aborted: false }, ctx);
		await new Promise((r) => setTimeout(r, 90));

		const completion = stripAnsi([...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "");
		assert.match(completion, /1 工具/, "Run 2 must not inherit Run 1's aborted tool count");
		assert.equal(completion.includes("想"), false, "Run 2 elapsed is 1s (<3s), must not inherit Run 1's aborted timer");
		assert.equal(state.notifications.length, notifCountBefore, "Run 2 (1s) must not emit >=3s total-elapsed notification");

		await harness.emit("session_shutdown", {}, ctx);
	} finally {
		Date.now = origNow;
	}
});

test("idle followUp/steer and direct agent_start after completed task start fresh without stale timer or tool totals", async () => {
	const origNow = Date.now;
	let fakeNow = 2_000_000;
	Date.now = () => fakeNow;
	try {
		const harness = createPiHarness();
		const state = createContext();
		const ctx = state.ctx as any;

		// Run 1: completes normally after 4s and 2 tools
		await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "task 1" }, ctx);
		await harness.emit("agent_start", {}, ctx);
		await harness.emit("tool_execution_start", { toolCallId: "c1", toolName: "read", args: { path: "a.ts" } }, ctx);
		fakeNow += 2_000;
		await harness.emit("tool_execution_end", { toolCallId: "c1", toolName: "read", isError: false, durationMs: 2_000 }, ctx);
		await harness.emit("tool_execution_start", { toolCallId: "c2", toolName: "edit", args: { path: "a.ts" } }, ctx);
		fakeNow += 2_000;
		await harness.emit("tool_execution_end", { toolCallId: "c2", toolName: "edit", isError: false, durationMs: 2_000 }, ctx);
		await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
		await harness.emit("agent_settled", { aborted: false }, ctx);

		// 60s idle gap, then idle followUp + steer inputs, then direct agent_start WITHOUT before_agent_start
		fakeNow += 60_000;
		const notifCountBefore = state.notifications.length;
		await harness.emit("input", { text: "new idle followUp", source: "interactive", streamingBehavior: "followUp" }, ctx);
		await harness.emit("input", { text: "new idle steer", source: "interactive", streamingBehavior: "steer" }, ctx);
		await harness.emit("agent_start", {}, ctx);
		await harness.emit("message_update", {
			message: { role: "assistant" },
			assistantMessageEvent: { type: "thinking_delta", delta: "fresh thought" },
		}, ctx);
		const thinkingLine = stripAnsi(state.messages.at(-1) ?? "");
		assert.equal(thinkingLine.includes("排队"), false, "idle followUp/steer must not leave ghost queued badge");
		assert.equal(thinkingLine.includes("1m"), false, "direct agent_start must not reuse previous completed task's agentStartMs");

		await harness.emit("tool_execution_start", { toolCallId: "c3", toolName: "read", args: { path: "b.ts" } }, ctx);
		fakeNow += 1_000;
		await harness.emit("tool_execution_end", { toolCallId: "c3", toolName: "read", isError: false, durationMs: 1_000 }, ctx);
		await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
		await harness.emit("agent_settled", { aborted: false }, ctx);
		await new Promise((r) => setTimeout(r, 90));

		const completion = stripAnsi([...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "");
		assert.match(completion, /1 工具/, "Run 2 via direct agent_start must count only its own 1 tool");
		assert.equal(completion.includes("想"), false, "Run 2 elapsed is 1s (<3s), must not carry over Run 1's timing");
		assert.equal(state.notifications.length, notifCountBefore, "Run 2 (1s) must not emit >=3s total-elapsed notification");

		await harness.emit("session_shutdown", {}, ctx);
	} finally {
		Date.now = origNow;
	}
});

test("parseConfigObject localizes root-object error in zh and en (direct, env auto-detect, and config import)", async () => {
	assert.equal(__testing.parseConfigObject([], "en").error, "Config root must be a JSON object");
	assert.equal(__testing.parseConfigObject(null, "zh").error, "配置根节点必须是 JSON 对象");

	const prevPiLang = process.env.PI_LANG;
	try {
		process.env.PI_LANG = "en";
		assert.equal(__testing.parseConfigObject("not-an-object").error, "Config root must be a JSON object");
		process.env.PI_LANG = "zh";
		assert.equal(__testing.parseConfigObject("not-an-object").error, "配置根节点必须是 JSON 对象");
	} finally {
		if (prevPiLang === undefined) delete process.env.PI_LANG;
		else process.env.PI_LANG = prevPiLang;
	}

	// End-to-end: /activity config import under English language surfaces localized error
	const workDir = path.join(TEST_ROOT, "localized-import");
	fs.mkdirSync(workDir, { recursive: true });
	fs.writeFileSync(path.join(workDir, "bad-root.json"), "[1, 2, 3]\n", "utf8");

	const harness = createPiHarness();
	const state = createContext({ cwd: workDir });
	const ctx = state.ctx as any;
	await harness.command("activity", "lang en", ctx);
	await harness.command("activity", "config import bad-root.json", ctx);
	assert.equal(state.notifications.at(-1)?.text, "Import failed: Config root must be a JSON object");

	await harness.emit("session_shutdown", {}, ctx);
});

test("reconcileSessionUsage avoids double-counting when message_end lacks timestamp or session_compact/tool_result/usage lack id", async () => {
	const entries: unknown[] = [];
	const harness = createPiHarness();
	const state = createContext({ entries: () => entries });
	const ctx = state.ctx as any;

	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "unkeyed usage" }, ctx);
	await harness.emit("agent_start", {}, ctx);

	// 1) Assistant message_end WITHOUT timestamp (dispatched twice for same ref + persisted in entries without id/timestamp)
	const unkeyedAssistant = {
		role: "assistant",
		usage: { input: 4000, output: 1000, cacheRead: 0, cacheWrite: 0, cost: { total: 0.02 } },
	};
	await harness.emit("message_end", { message: unkeyedAssistant }, ctx);
	await harness.emit("message_end", { message: unkeyedAssistant }, ctx);
	entries.push({
		type: "message",
		message: {
			role: "assistant",
			usage: { input: 4000, output: 1000, cacheRead: 0, cacheWrite: 0, cost: { total: 0.02 } },
		},
	});

	// 2) session_compact WITHOUT id + persisted compaction entry WITHOUT id
	const unkeyedCompact = {
		tokensBefore: 30000,
		usage: { input: 1500, output: 500, cacheRead: 0, cacheWrite: 0, cost: { total: 0.01 } },
	};
	await harness.emit("session_compact", {
		type: "session_compact",
		compactionEntry: unkeyedCompact,
		reason: "manual",
		willRetry: false,
		fromExtension: false,
	}, ctx);
	entries.push({
		type: "compaction",
		tokensBefore: 30000,
		usage: { input: 1500, output: 500, cacheRead: 0, cacheWrite: 0, cost: { total: 0.01 } },
	});

	// 3) tool_result WITHOUT toolCallId + persisted toolResult WITHOUT toolCallId/id
	await harness.emit("tool_result", {
		toolName: "codemode",
		isError: false,
		usage: { input: 800, output: 200, cacheRead: 0, cacheWrite: 0, cost: { total: 0.005 } },
	}, ctx);
	entries.push({
		type: "message",
		message: {
			role: "toolResult",
			usage: { input: 800, output: 200, cacheRead: 0, cacheWrite: 0, cost: { total: 0.005 } },
		},
	});

	// 4) usage entry in session log WITHOUT id
	entries.push({
		type: "usage",
		usage: { input: 1700, output: 300, cacheRead: 0, cacheWrite: 0, cost: { total: 0.015 } },
	});

	// Reconcile at agent_settled + repeated /activity stats calls must stay idempotent!
	// Expected totals: output = 1000+500+200+300 = 2.0k; total tok = 5k+2k+1k+2k = 10.0k; cost = 0.02+0.01+0.005+0.015 = $0.050
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await new Promise((r) => setTimeout(r, 90));

	const settled = stripAnsi([...state.statuses].reverse().find((s) => s.key === "working-activity-done" && s.value)?.value ?? "");
	assert.match(settled, /2\.0k tok/, "outputTokens must not double-count unkeyed live + reconciled entries");

	await harness.command("activity", "stats", ctx);
	const stats1 = state.notifications.at(-1)?.text ?? "";
	assert.match(stats1, /\$0\.050/);
	assert.match(stats1, /10\.0k tok/);

	// Running /activity stats a second time must NOT re-count any unkeyed session entries
	await harness.command("activity", "stats", ctx);
	const stats2 = state.notifications.at(-1)?.text ?? "";
	assert.equal(stats2, stats1, "repeated reconcileSessionUsage calls must be idempotent for unkeyed entries");

	// Second distinct turn with an unkeyed assistant message having IDENTICAL usage IS counted once more
	await harness.emit("before_agent_start", { messageType: "user", systemPrompt: "", systemPromptOptions: { sections: {} }, prompt: "turn 2" }, ctx);
	await harness.emit("agent_start", {}, ctx);
	await harness.emit("message_end", {
		message: {
			role: "assistant",
			usage: { input: 4000, output: 1000, cacheRead: 0, cacheWrite: 0, cost: { total: 0.02 } },
		},
	}, ctx);
	entries.push({
		type: "message",
		message: {
			role: "assistant",
			usage: { input: 4000, output: 1000, cacheRead: 0, cacheWrite: 0, cost: { total: 0.02 } },
		},
	});
	await harness.emit("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] }, ctx);
	await harness.emit("agent_settled", { aborted: false }, ctx);
	await harness.command("activity", "stats", ctx);
	const stats3 = state.notifications.at(-1)?.text ?? "";
	assert.match(stats3, /\$0\.070/, "second distinct unkeyed assistant message with identical usage must be counted once");
	assert.match(stats3, /15\.0k tok/);

	await harness.emit("session_shutdown", {}, ctx);
});
