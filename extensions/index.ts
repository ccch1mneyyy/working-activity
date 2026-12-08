/**
 * working-activity — Working 行：实时显示模型在做什么（中英双语 + 活泼动画 + PI 1.8 适配）
 *
 * 数据：tool_execution_start/update/end、message_update/end、tool_result、
 *       ui_prompt_start/end、session_compact(_failed)、model_select、
 *       thinking_level_select、input 等事件（无二次模型调用）
 *
 * 动画：
 *   - 指示器多套预设（/activity frames <名> 切换，共 31 套 + random）
 *   - 文案星辉扫过：主题 accent 提亮/加深光带（适配暗/亮主题与非真彩终端）
 *   - 思考文案约 2.6s 轮换 + 省略号呼吸；并行工具 1.2s 轮播；>2.5s 显示秒数
 *
 * 配置持久化：~/.pi/agent/working-activity.json
 */
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { getAgentDir, getSettingsListTheme } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext, UIPromptKind } from "@earendil-works/pi-coding-agent";
import {
	Container,
	SettingsList,
	Text,
	type AutocompleteItem,
	type SettingItem,
	type TuiMouseEvent,
} from "@earendil-works/pi-tui";
import * as piTui from "@earendil-works/pi-tui";

// ─── 类型与工具函数 ───────────────────────────────────────────────

type Lang = "zh" | "en";
type LangSetting = "auto" | Lang;
type NarrationDisplay = "show" | "dim" | "hide";

function unrefTimer<T>(timer: T): T {
	(timer as { unref?: () => void } | null)?.unref?.();
	return timer;
}

const graphemeSegmenter = typeof Intl.Segmenter === "function"
	? new Intl.Segmenter(undefined, { granularity: "grapheme" })
	: null;

function splitGraphemes(text: string): string[] {
	if (!graphemeSegmenter) return Array.from(text);
	return Array.from(graphemeSegmenter.segment(text), (part) => part.segment);
}

/** CJK / 全角 / Emoji 终端列宽判定（pi-tui 回退用） */
function isWideCodePoint(cp: number): boolean {
	return (
		(cp >= 0x1100 && cp <= 0x115f) ||
		(cp >= 0x2300 && cp <= 0x27bf) ||
		(cp >= 0x2e80 && cp <= 0xa4cf) ||
		(cp >= 0xac00 && cp <= 0xd7a3) ||
		(cp >= 0xf900 && cp <= 0xfaff) ||
		(cp >= 0xfe30 && cp <= 0xfe4f) ||
		(cp >= 0xff00 && cp <= 0xff60) ||
		(cp >= 0xffe0 && cp <= 0xffe6) ||
		(cp >= 0x20000 && cp <= 0x3fffd) ||
		(cp >= 0x1f000 && cp <= 0x1faff)
	);
}

const FALLBACK_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const FALLBACK_APC_DCS_RE = /\x1b[_P^][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const FALLBACK_CSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]/g;

/** 剥离全部终端转义序列（优先调用 pi-tui.stripTerminalSequences） */
function stripTerminal(s: string): string {
	if (typeof piTui.stripTerminalSequences === "function") {
		return piTui.stripTerminalSequences(s);
	}
	return s
		.replace(FALLBACK_OSC_RE, "")
		.replace(FALLBACK_APC_DCS_RE, "")
		.replace(FALLBACK_CSI_RE, "");
}

/** 清理模型/工具输出的不可信文本为单行安全片段 */
function sanitizeFragment(value: string): string {
	return stripTerminal(value)
		.replace(CONTROL_CHARS_RE, " ")
		.replace(/\s+/g, " ")
		.trim();
}

/** 终端可见列宽（优先调用 pi-tui.visibleWidth） */
function measureWidth(text: string): number {
	if (typeof piTui.visibleWidth === "function") {
		return piTui.visibleWidth(text);
	}
	const plain = stripTerminal(text);
	let width = 0;
	for (const g of splitGraphemes(plain)) {
		if (/^[\u200d\ufe0e\ufe0f]+$/.test(g)) continue;
		const cp = g.codePointAt(0);
		if (cp === undefined) continue;
		if (g.includes("\ufe0e")) width += 1;
		else width += isWideCodePoint(cp) ? 2 : 1;
	}
	return width;
}

/** 按终端可见列宽截断（保留 ANSI 转义安全，优先调用 pi-tui.truncateToWidth） */
function truncateLine(text: string, maxCols: number, ellipsis = "…"): string {
	if (maxCols <= 0) return "";
	if (measureWidth(text) <= maxCols) return text;
	if (typeof piTui.truncateToWidth === "function") {
		return piTui.truncateToWidth(text, maxCols, ellipsis);
	}
	const plain = stripTerminal(text);
	const ellipsisWidth = measureWidth(ellipsis);
	const limit = Math.max(0, maxCols - ellipsisWidth);
	let width = 0;
	let out = "";
	for (const g of splitGraphemes(plain)) {
		const w = measureWidth(g);
		if (width + w > limit) break;
		out += g;
		width += w;
	}
	return out + ellipsis;
}

/** 按列宽截断纯文本，尽量在词/子句边界回退（不把英文单词切半） */
function cutToWidth(text: string, maxCols: number): string {
	if (measureWidth(text) <= maxCols) return text;
	const graphemes = splitGraphemes(text);
	let width = 0;
	let endIdx = graphemes.length;
	for (let i = 0; i < graphemes.length; i++) {
		const w = measureWidth(graphemes[i]!);
		if (width + w > maxCols) {
			endIdx = i;
			break;
		}
		width += w;
	}
	const head = graphemes.slice(0, endIdx).join("");
	const soft = Math.max(
		head.lastIndexOf(" "),
		head.lastIndexOf("\t"),
		head.lastIndexOf("，"),
		head.lastIndexOf("、"),
		head.lastIndexOf(";"),
		head.lastIndexOf("；"),
		head.lastIndexOf(","),
	);
	return soft > 0 ? head.slice(0, soft) : head;
}

/** 列宽感知短文本截断（清理控制字符，不超过 maxCols 列） */
function short(s: string, maxCols = 48): string {
	const t = sanitizeFragment(s);
	if (measureWidth(t) <= maxCols) return t;
	const limit = Math.max(1, maxCols - 1);
	let width = 0;
	let out = "";
	for (const g of splitGraphemes(t)) {
		const w = measureWidth(g);
		if (width + w > limit) break;
		out += g;
		width += w;
	}
	return `${out.trimEnd()}…`;
}

/** 工作行宽度预算，防止窄终端换行抖动 */
function budgetWorkingLine(line: string, terminalCols?: number): string {
	const cols = typeof terminalCols === "number" && Number.isFinite(terminalCols) && terminalCols > 0
		? terminalCols
		: 120;
	const budget = Math.max(28, Math.min(cols - 10, 160));
	if (measureWidth(line) <= budget) return line;
	return truncateLine(line, budget, "…");
}

// ─── 语言解析（auto | zh | en）────────────────────────────────────

function resolveLang(
	setting: LangSetting | undefined,
	env: NodeJS.ProcessEnv = process.env,
	intlLocale?: string,
): Lang {
	if (setting === "zh" || setting === "en") return setting;
	const rawEnv = env.PI_LANG || env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
	const envLocale = rawEnv.split(".")[0]?.trim().toLowerCase() ?? "";
	if (envLocale.startsWith("zh")) return "zh";
	if (envLocale.startsWith("en")) return "en";
	if (envLocale === "c" || envLocale === "posix") return "en";

	let detected = intlLocale;
	if (detected === undefined) {
		try {
			detected = Intl.DateTimeFormat().resolvedOptions().locale;
		} catch {
			detected = "";
		}
	}
	const normIntl = (detected || "").trim().toLowerCase();
	if (normIntl.startsWith("zh")) return "zh";
	if (normIntl.startsWith("en")) return "en";
	return "zh";
}

// ─── 指示器预设 ───────────────────────────────────────────────────

// \uFE0E = 强制文本渲染，防止 Windows 把符号画成彩色 emoji（绿块问题）
const TE = "\uFE0E";

const FRAME_PRESETS: Record<string, { frames: string[]; intervalMs: number }> = {
	claude: {
		frames: ["·", `✢${TE}`, "*", `✶${TE}`, `✻${TE}`, `✽${TE}`, `✻${TE}`, `✶${TE}`, "*", `✢${TE}`],
		intervalMs: 150,
	},
	star2: { frames: [`✶${TE}`, `✸${TE}`, `✹${TE}`, `✺${TE}`, `✹${TE}`, `✷${TE}`], intervalMs: 140 },
	sand: {
		frames: ["⠁", "⠂", "⠄", "⡀", "⡈", "⡐", "⡠", "⣀", "⣁", "⣂", "⣄", "⣌", "⣔", "⣤", "⣥", "⣦", "⣮", "⣶", "⣷", "⣿", "⡿", "⠿", "⢟", "⠟", "⡛", "⠛", "⠫", "⢋", "⠋", "⠍", "⡉", "⠉", "⠑", "⠡", "⢁"],
		intervalMs: 120,
	},
	triangle: { frames: ["◢", "◣", "◤", "◥"], intervalMs: 180 },
	box: { frames: ["▖", "▘", "▝", "▗"], intervalMs: 180 },
	box2: { frames: ["▌", "▀", "▐", "▄"], intervalMs: 180 },
	corners: { frames: ["◰", "◳", "◲", "◱"], intervalMs: 190 },
	point: { frames: ["∙∙∙", "●∙∙", "∙●∙", "∙∙●", "∙∙∙"], intervalMs: 190 },
	layer: { frames: ["-", "=", "≡"], intervalMs: 220 },
	flip: { frames: ["_", "_", "_", "-", "`", "`", "'", "´", "-", "_", "_", "_"], intervalMs: 140 },
	aesthetic: {
		frames: ["▰▱▱▱▱▱▱", "▰▰▱▱▱▱▱", "▰▰▰▱▱▱▱", "▰▰▰▰▱▱▱", "▰▰▰▰▰▱▱", "▰▰▰▰▰▰▱", "▰▰▰▰▰▰▰", "▰▱▱▱▱▱▱"],
		intervalMs: 140,
	},
	hamburger: { frames: ["☱", "☲", "☴"], intervalMs: 220 },
	moon: { frames: ["◐", "◓", "◑", "◒"], intervalMs: 240 },
	moon8: { frames: ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"], intervalMs: 120 },
	"whale-spout": {
		frames: ["🐳  ", "🐳° ", "🐳|°", "🐳║°", "🐳|°", "🐳° ", "🐳  "],
		intervalMs: 160,
	},
	"whale-spin": {
		frames: ["🐳→", "🐳↘", "🐳↓", "🐳↙", "🐳←", "🐳↖", "🐳↑", "🐳↗"],
		intervalMs: 150,
	},
	comet: {
		frames: ["●    ", " ●   ", "  ●  ", "   ● ", "    ●", "   ● ", "  ●  ", " ●   "],
		intervalMs: 160,
	},
	breathe: { frames: ["▁", "▃", "▅", "▇", "▅", "▃"], intervalMs: 210 },
	dots: { frames: ["⣾", "⣷", "⣯", "⣟", "⡿", "⢿", "⣻", "⣽"], intervalMs: 140 },
	arrow: { frames: ["←", "↖", "↑", "↗", "→", "↘", "↓", "↙"], intervalMs: 160 },
	spark: { frames: ["·", "∘", "°", "✧", "°", "∘"], intervalMs: 240 },
	bar: { frames: ["▏", "▎", "▍", "▌", "▋", "▊", "▉", "█", "▉", "▊", "▋", "▌", "▍", "▎"], intervalMs: 120 },
	braille: { frames: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], intervalMs: 120 },
	arc: { frames: ["◜", "◠", "◝", "◞", "◡", "◟"], intervalMs: 160 },
	circle: { frames: ["◴", "◷", "◶", "◵"], intervalMs: 190 },
	grow: { frames: [".", "o", "O", "0", "O", "o"], intervalMs: 210 },
	noise: { frames: ["▓", "▒", "░", "▒"], intervalMs: 160 },
	bounce: { frames: ["⠁", "⠂", "⠄", "⡀", "⢀", "⠠", "⠐", "⠈"], intervalMs: 140 },
	bar2: {
		frames: [
			"[    ]", "[=   ]", "[==  ]", "[=== ]", "[ ===]",
			"[  ==]", "[   =]", "[    ]", "[   =]", "[  ==]",
			"[ ===]", "[=== ]", "[==  ]", "[=   ]",
		],
		intervalMs: 140,
	},
	dqpb: { frames: ["d", "q", "p", "b"], intervalMs: 210 },
	toggle: { frames: ["⊶", "⊷"], intervalMs: 300 },
};
const DEFAULT_PRESET = "moon8";

// ─── git 分支上下文感知 ─────────────────────────────────────────

const GIT_BRANCH_TTL_MS = 20_000;
let gitBranchCache: { cwd: string; branch: string | null; atMs: number } | null = null;
let gitBranchRequestSeq = 0;
const GIT_TOOL_RE = /^(?:git|git_diff|git_commit|git_push|git_pull|git_checkout|git_branch|git_merge|git_rebase|github|gh)$/i;

/** 判断是否为 git 操作：工具名命中，或 shell 类工具的 command/cmd/cmdline 含 git */
function isGitTool(toolName: string, args: unknown): boolean {
	const trimmed = toolName.trim();
	if (GIT_TOOL_RE.test(trimmed)) return true;
	if (/^(?:bash|shell|run|exec|cmd|powershell|pwsh)$/i.test(trimmed)) {
		const record = (args ?? {}) as Record<string, unknown>;
		const cmd =
			typeof record.command === "string"
				? record.command
				: typeof record.cmd === "string"
					? record.cmd
					: record.cmdline;
		return typeof cmd === "string" && /\bgit\s+/.test(cmd);
	}
	return false;
}

function runGitBranch(cwd: string): Promise<string | null> {
	return new Promise((resolve) => {
		execFile("git", ["branch", "--show-current"], { cwd, timeout: 800, windowsHide: true }, (err, stdout) => {
			if (err) {
				resolve(null);
				return;
			}
			const branch = stdout.trim();
			resolve(branch.length > 0 ? branch : null);
		});
	});
}

/** fire-and-forget 刷新分支缓存：TTL 过期时不清空旧分支（避免闪烁），cwd 无效则跳过 */
function refreshGitBranch(cwd: string | undefined): void {
	if (typeof cwd !== "string" || !cwd.trim()) return;
	if (gitBranchCache && gitBranchCache.cwd === cwd && Date.now() - gitBranchCache.atMs < GIT_BRANCH_TTL_MS) return;
	const token = ++gitBranchRequestSeq;
	const prevBranch = gitBranchCache && gitBranchCache.cwd === cwd ? gitBranchCache.branch : null;
	gitBranchCache = { cwd, branch: prevBranch, atMs: Date.now() };
	void runGitBranch(cwd).then((branch) => {
		if (gitBranchRequestSeq !== token) return;
		gitBranchCache = { cwd, branch, atMs: Date.now() };
	});
}

const DONE_STATUS_KEY = "working-activity-done";
const MODEL_STATUS_KEY = "working-activity-model";
const DEBUG_LOG_MAX_BYTES = 512 * 1024;

function debugLogPath(): string {
	return path.join(getAgentDir(), "working-activity-debug.log");
}

// ─── 配置读写 ─────────────────────────────────────────────────────

type Config = {
	frames: string;
	customPhrases?: string[];
	customActions?: Record<string, string[]>;
	narrate?: boolean;
	/** Assistant chat transcript display of raw `⏵` narration lines (PI 1.8 registerMarkdownTransformer) */
	narrationDisplay?: NarrationDisplay;
	/** Language preference: auto | zh | en */
	lang?: LangSetting;
	debugLog?: boolean;
	contextWarnAt?: number;
	contextDangerAt?: number;
	showTokPerSec?: boolean;
	workRemindAt?: number;
	mode?: "lively" | "minimal";
	features?: Record<string, boolean>;
};

const KNOWN_CONFIG_KEYS = new Set([
	"frames",
	"customPhrases",
	"customActions",
	"narrate",
	"narrationDisplay",
	"lang",
	"debugLog",
	"contextWarnAt",
	"contextDangerAt",
	"showTokPerSec",
	"workRemindAt",
	"mode",
	"features",
]);

const FEATURE_FLAGS = [
	"phrases",
	"rareEggs",
	"nightPhrases",
	"weekend",
	"holidays",
	"combo",
	"failPhrases",
	"modelQuips",
	"shimmer",
	"continuePhrases",
	"cost",
	"contextHud",
	"queue",
] as const;

const FEATURE_LABELS_ZH: Record<(typeof FEATURE_FLAGS)[number], string> = {
	phrases: "俏皮文案",
	rareEggs: "稀有彩蛋",
	nightPhrases: "深夜文案",
	weekend: "周末问候",
	holidays: "节假日彩蛋",
	combo: "工具连击",
	failPhrases: "失败文案",
	modelQuips: "模型切换梗",
	shimmer: "星辉效果",
	continuePhrases: "打断接梗",
	cost: "成本与 token",
	contextHud: "常驻上下文 HUD",
	queue: "排队消息徽章",
};

const FEATURE_LABELS_EN: Record<(typeof FEATURE_FLAGS)[number], string> = {
	phrases: "Playful phrases",
	rareEggs: "Rare easter eggs",
	nightPhrases: "Night-owl phrases",
	weekend: "Weekend greeting",
	holidays: "Holiday eggs",
	combo: "Tool combo",
	failPhrases: "Failure phrases",
	modelQuips: "Model/thinking quips",
	shimmer: "Shimmer effect",
	continuePhrases: "Resume comeback",
	cost: "Cost & tokens",
	contextHud: "Subtle ctx HUD",
	queue: "Queued badge",
};

function configPath(): string {
	return path.join(getAgentDir(), "working-activity.json");
}

type ConfigReadResult = {
	cfg: Config;
	raw: Record<string, unknown>;
	error?: string;
};

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function normalizeThresholds(cfg: Config): Config {
	const warnAt = cfg.contextWarnAt ?? 80;
	const dangerAt = cfg.contextDangerAt ?? 95;
	if (warnAt > 0 && dangerAt > 0 && dangerAt < warnAt) {
		return { ...cfg, contextDangerAt: warnAt };
	}
	return cfg;
}

function unknownRawKeys(raw: Record<string, unknown>): Record<string, unknown> {
	const extra: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (!KNOWN_CONFIG_KEYS.has(key)) extra[key] = value;
	}
	return extra;
}

/** 把任意 JSON 对象解析为合法 Config（未知键保留在 raw，供写回） */
function parseConfigObject(
	parsed: unknown,
	lang: Lang = resolveLang("auto"),
): { cfg: Config; raw: Record<string, unknown>; error?: string } {
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		return {
			cfg: { frames: DEFAULT_PRESET, narrate: true },
			raw: {},
			error: lang === "en" ? "Config root must be a JSON object" : "配置根节点必须是 JSON 对象",
		};
	}
	const raw = parsed as Record<string, unknown>;
	const cfg: Config = { frames: DEFAULT_PRESET, narrate: true };
	if (typeof raw.frames === "string" && (FRAME_PRESETS[raw.frames] || raw.frames === "random")) {
		cfg.frames = raw.frames;
	}
	if (Array.isArray(raw.customPhrases)) {
		cfg.customPhrases = raw.customPhrases.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0);
	}
	if (typeof raw.narrate === "boolean") cfg.narrate = raw.narrate;
	if (raw.narrationDisplay === "show" || raw.narrationDisplay === "dim" || raw.narrationDisplay === "hide") {
		cfg.narrationDisplay = raw.narrationDisplay;
	}
	if (raw.lang === "auto" || raw.lang === "zh" || raw.lang === "en") {
		cfg.lang = raw.lang;
	}
	if (typeof raw.debugLog === "boolean") cfg.debugLog = raw.debugLog;
	if (typeof raw.contextWarnAt === "number" && Number.isFinite(raw.contextWarnAt) && raw.contextWarnAt >= 0 && raw.contextWarnAt <= 100) {
		cfg.contextWarnAt = raw.contextWarnAt;
	}
	if (typeof raw.contextDangerAt === "number" && Number.isFinite(raw.contextDangerAt) && raw.contextDangerAt >= 0 && raw.contextDangerAt <= 100) {
		cfg.contextDangerAt = raw.contextDangerAt;
	}
	if (typeof raw.showTokPerSec === "boolean") cfg.showTokPerSec = raw.showTokPerSec;
	if (typeof raw.workRemindAt === "number" && Number.isFinite(raw.workRemindAt) && raw.workRemindAt >= 0 && raw.workRemindAt <= 24) {
		cfg.workRemindAt = raw.workRemindAt;
	}
	if (raw.customActions && typeof raw.customActions === "object" && !Array.isArray(raw.customActions)) {
		const ca: Record<string, string[]> = {};
		for (const [key, value] of Object.entries(raw.customActions)) {
			const actions = Array.isArray(value)
				? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim())
				: [];
			if (key.trim() && actions.length > 0) ca[key.trim()] = actions;
		}
		if (Object.keys(ca).length > 0) cfg.customActions = ca;
	}
	if (raw.mode === "lively" || raw.mode === "minimal") cfg.mode = raw.mode;
	if (raw.features && typeof raw.features === "object" && !Array.isArray(raw.features)) {
		const f: Record<string, boolean> = {};
		for (const [k, v] of Object.entries(raw.features)) {
			if (typeof v === "boolean") f[k] = v;
		}
		if (Object.keys(f).length > 0) cfg.features = f;
	}
	return { cfg: normalizeThresholds(cfg), raw };
}

function readConfig(lang: Lang = resolveLang("auto")): ConfigReadResult {
	if (!fs.existsSync(configPath())) {
		return { cfg: { frames: DEFAULT_PRESET, narrate: true }, raw: {} };
	}
	try {
		const parsed = JSON.parse(fs.readFileSync(configPath(), "utf8")) as unknown;
		const result = parseConfigObject(parsed, lang);
		if (result.error) {
			return { cfg: { frames: DEFAULT_PRESET, narrate: true }, raw: {}, error: result.error };
		}
		return { cfg: result.cfg, raw: result.raw };
	} catch (error) {
		return {
			cfg: { frames: DEFAULT_PRESET, narrate: true },
			raw: {},
			error: errorText(error),
		};
	}
}

function writeConfig(cfg: Config, raw: Record<string, unknown>): void {
	fs.mkdirSync(path.dirname(configPath()), { recursive: true });
	// 仅保留未知自定义键；已知键全部以合法归一化后的 cfg 为准，防止非法值写回落盘。
	const sanitized = { ...unknownRawKeys(raw), ...cfg };
	fs.writeFileSync(configPath(), JSON.stringify(sanitized, null, 2) + "\n", "utf8");
}

// ─── 双语文案池 ───────────────────────────────────────────────────

const ACTION_MAP_ZH: Array<{ test: RegExp; actions: string[] }> = [
	{ test: /^(read|read_file|cat)$/i, actions: ["翻翻文档","让我康康","读一下","看一眼","翻阅中","读读看","翻翻","看看","瞄一眼","康康","翻一页","翻翻看"] },
	{ test: /^(write|write_file|create_file)$/i, actions: ["写写写","下笔中","码字呢","写一段","记录一下","改改再写","写一下","记下来","落笔","开写","存个文件"] },
	{ test: /^(edit|edit_file|str_replace|apply_patch|search_replace)$/i, actions: ["改改","修修补补","润色一下","编辑中","调整调整","改一改","修一下","改两行","调一下","补一刀","动动手指"] },
	{ test: /^(bash|shell|run|exec|powershell|pwsh|cmd)$/i, actions: ["跑个命令","bash一下","敲敲指令","命令行走起","执行一下","敲回车","跑一下","敲个命令","跑命令","使唤终端","跑个腿"] },
	{ test: /^(grep|rg|search|search_in_files|ffgrep)$/i, actions: ["搜搜东西","grep 一下","找找匹配","关键词走你","过滤中","搜搜看","搜搜","找找","搜一下","扫一眼","挖一挖"] },
	{ test: /^(find|glob|fffind)$/i, actions: ["找找文件","找一下","寻宝中","找啊找","文件在哪","查找中","摸一下","搜搜目录"] },
	{ test: /^(ls|list_dir|list)$/i, actions: ["列个清单","看看目录","ls 看一眼","瞄一下文件","目录走起","列出来","列一下","瞟一眼","翻翻"] },
	{ test: /^(web_search|search_web|brave|tavily|exa|search-layer)$/i, actions: ["网上搜搜","搜一下","网络冲浪","查找资料","搜搜看","上网瞄瞄","上网搜搜","查查","搜一圈","打听一下"] },
	{ test: /^(web_fetch|fetch|fetch_content|get_search_content|batch_web_fetch)$/i, actions: ["抓个页面","拉取一下","fetch 中","扒拉网页","取点内容","抓取资料","扒一下","拉一下","打开看看"] },
	{ test: /^(codemode|code_mode)$/i, actions: ["跑段脚本","脚本执行","codemode 走起","编排执行","写段代码跑"] },
	{ test: /^(tool_search|search_tools)$/i, actions: ["找找工具","搜搜工具","翻工具箱","查查工具"] },
	{ test: /^(mcp)$/i, actions: ["mcp 连一下","调个服务","接个工具","mcp 走你","调接口","连一下","调个工具","喊外援","接一下","问问插件"] },
	{ test: /^(recall)$/i, actions: ["回想一下","回忆中","提取记忆","想起啥了","记起来","翻翻记忆","想想之前"] },
	{ test: /^(subagent|agent|task)$/i, actions: ["派个小弟","小助手出动","支个 agent","让小弟跑腿","代理干活","子任务起飞","分个任务","交给小弟","派出去"] },
	{ test: /^(todo|todo_write|manage_todo_list)$/i, actions: ["列个待办","写个清单","todo 安排","记一下","待办走起","清单一下","记个待办","划个清单","打个勾"] },
	{ test: /^(browser|chrome|playwright|agent_browser|chrome_devtools)/i, actions: ["开个浏览器","浏览器跑腿","网页操作","浏览器干活","开网页","开浏览器","点点页面","开个页面"] },
	{ test: /^(git|gh|github)/i, actions: ["git 操作","提交一下","版本控制","git 走你","提交代码","管个仓库","git 一下"] },
	{ test: /^(notebook|jupyter)/i, actions: ["笔记本记下","写个笔记","记个笔记","本子写写","记录东西","跑个 cell"] },
	{ test: /^(ctx_execute|ctx_execute_file|ctx_batch_execute)$/i, actions: ["上下文执行","跑上下文","ctx 执行","执行一下","上下文操作","运行中","跑段代码","算一下","后台跑一下"] },
	{ test: /^(ctx_search|ctx_index|ctx_fetch_and_index)$/i, actions: ["搜上下文","上下文搜搜","ctx 查找","找找上下文","搜一下历史","找找记录","翻知识库","查索引","搜一下笔记"] },
	{ test: /^(ctx_stats|ctx_doctor|ctx_upgrade|ctx_purge|ctx_insight)$/i, actions: ["统计一下","上下文统计","ctx 状态","看个状态","统计中","看看数目","看看状态","诊断一下","查一下"] },
	{ test: /^(ask_user_question|ask)$/i, actions: ["提问中","问一个问题","ask 一下","请教一下","问问看","问一问","问你个事","确认一下","问问你"] },
	{ test: /^(goal_complete|goal_blocked)$/i, actions: ["定个目标","设定目标","goal 设置","目标走起","规划一下","目标确认","标记目标","更新进度","打个勾"] },
];

const ACTION_MAP_EN: Array<{ test: RegExp; actions: string[] }> = [
	{ test: /^(read|read_file|cat)$/i, actions: ["Reading","Peeking at","Skimming","Checking out","Eyes on","Looking over"] },
	{ test: /^(write|write_file|create_file)$/i, actions: ["Writing","Drafting","Saving","Putting words down","Creating"] },
	{ test: /^(edit|edit_file|str_replace|apply_patch|search_replace)$/i, actions: ["Editing","Patching","Tweaking","Polishing","Adjusting","Touching up"] },
	{ test: /^(bash|shell|run|exec|powershell|pwsh|cmd)$/i, actions: ["Running","Executing","Shelling out","Firing command","Terminal time"] },
	{ test: /^(grep|rg|search|search_in_files|ffgrep)$/i, actions: ["Searching","Grepping","Hunting matches","Sifting through","Scanning"] },
	{ test: /^(find|glob|fffind)$/i, actions: ["Finding files","File hunt","Looking for paths","Scanning files"] },
	{ test: /^(ls|list_dir|list)$/i, actions: ["Listing","Peeking at dir","Taking inventory","Checking dir"] },
	{ test: /^(web_search|search_web|brave|tavily|exa|search-layer)$/i, actions: ["Searching web","Looking it up","Researching","Web diving"] },
	{ test: /^(web_fetch|fetch|fetch_content|get_search_content|batch_web_fetch)$/i, actions: ["Fetching page","Pulling content","Grabbing URL","Loading page"] },
	{ test: /^(codemode|code_mode)$/i, actions: ["Running codemode","Scripting it","Executing script","Orchestrating"] },
	{ test: /^(tool_search|search_tools)$/i, actions: ["Searching tools","Checking toolbox","Finding tools","Looking up tools"] },
	{ test: /^(mcp)$/i, actions: ["Calling MCP","Hitting service","MCP call","Talking to server"] },
	{ test: /^(recall)$/i, actions: ["Recalling","Digging memory","Checking archives"] },
	{ test: /^(subagent|agent|task)$/i, actions: ["Delegating","Sending subagent","Calling helper","Drafting minion"] },
	{ test: /^(todo|todo_write|manage_todo_list)$/i, actions: ["Updating todos","Checking list","Adding checkbox"] },
	{ test: /^(browser|chrome|playwright|agent_browser|chrome_devtools)/i, actions: ["Driving browser","Clicking around","Browsing","Opening page"] },
	{ test: /^(git|gh|github)/i, actions: ["Git-ing","Version control","Git ops","Checking repo"] },
	{ test: /^(notebook|jupyter)/i, actions: ["Running cell","Editing notebook","Jotting down"] },
	{ test: /^(ctx_execute|ctx_execute_file|ctx_batch_execute)$/i, actions: ["Running context","Executing snippet","Context ops"] },
	{ test: /^(ctx_search|ctx_index|ctx_fetch_and_index)$/i, actions: ["Searching context","Indexing notes","Digging knowledge base"] },
	{ test: /^(ctx_stats|ctx_doctor|ctx_upgrade|ctx_purge|ctx_insight)$/i, actions: ["Context stats","Checking status","Diagnosing"] },
	{ test: /^(ask_user_question|ask)$/i, actions: ["Asking you","Quick question","Pinging the human"] },
	{ test: /^(goal_complete|goal_blocked)$/i, actions: ["Updating goals","Tracking objective"] },
];

const FALLBACK_ACTIONS_ZH = ["干活", "调用", "整一下", "搞一下", "动动手", "处理中"];
const FALLBACK_ACTIONS_EN = ["Working on it", "Running", "Handling", "Calling", "Processing"];

const THINKING_PHRASES_ZH = [
	"嗯…让我捋捋","盘一下盘一下","大脑转起来了","思考.gif","给我一秒","脑子在冒烟","想呢想呢","别催别催",
	"啾，让我想想","让我琢磨下","嗯…等一下哦","正在盘逻辑","小脑瓜动一下","嗯？哦…","让我理理","翻翻脑子",
	"回想中","等一下下","让我嗅嗅","脑内风暴中","嗯…让我品品","滴滴滴思考中","稍等，在想","盘明白了么",
	"挠头…","让子弹飞一会","让我脑补一下","加载中","你说 我在听","噢…是这样","让我嚼一嚼","嗯…有点意思",
	"搓搓手想想","等下，在想","让我康康","想好了告诉你","脑子转圈圈","嗯…让我反应下","等下下嘛","思路加载中",
	"琢磨中","嗯…让我拆一下","盘，都可以盘","让我嗅探一下","脑内跑火车","嗯…让我缓一下","滴滴，想呢","思索.jpg",
	"嗯…有点东西","让我品","小跑一下思路","等下，有画面了","让我咀嚼","嗯…发会儿呆","思考泡泡","脑电波传输中",
	"嗯…转转","等下，盘好了","让我回味","嗯…让我偷想一下","滴滴滴","思考的鱼","嗯…让我摸一下","脑子在煮咖啡",
	"等下，我打个腹稿","嗯…重启一下","让我挠墙","嗯，来了来了","脑子冒泡泡","嗯…有点烫","思考猫猫","让我咕噜一下",
	"嗯…盘它","等下，我闪个思路","脑子在蹦迪","嗯…","让我想想","盘一下","啾","lol","hm","oh","ok","um","heh",
	"uh","nah","mm","wow","nice","rgrg","okk","hhh","emm","emmm","CPU烧了","让我打个log看看","先跑一下试试",
	"定位一下","排查一下","看看日志","抓个包看看","loading 99%","让我捋一下逻辑",
];

const THINKING_PHRASES_EN = [
	"Thinking…","Pondering…","Mulling it over","Brain.exe running","Loading thoughts…","Deep in thought",
	"Hmm…","Cogitating","Reasoning intensifies","On it","Working it out","Connecting the dots","Crunching ideas",
	"Chewing on it","Neurons firing","Reticulating splines","Thinking cap on","Give me a sec","Halfway there",
	"Still thinking","Turning the crank","Ideas brewing","Let me cook","Cooking…","Brain cells: engaged",
	"Processing…","Almost","Gathering thoughts","In the zone","Summoning wisdom","Checking the details",
	"Tracing the logic","Mapping it out","lol","hm","oh","ok","um","heh","mm","nice","loading 99%",
];

const THINKING_PHRASES_30S_ZH = ["嗯，让我细想想","30秒了，还在盘","等下，快好了","别急，就快出结果了","让我再捋一捋","嗯…思路没断","30秒，快了","等等，有眉目了","有点久…","转圈圈…","马上马上","快了快了","别走，就快好了","在盘了呢","还在定位","快复现了"];
const THINKING_PHRASES_1M_ZH = ["1分钟，还在想","这题有点东西","让我再钻研下","嗯…问题不简单","1分钟，别走开","盘得有点深","脑细胞在燃烧","等等，快盘清了","还在努力…","这个有点绕…","烧脑中…","别走，快了","一分钟了，再等等","这题值得盘","还在排查","这个有点复杂"];
const THINKING_PHRASES_5M_ZH = ["5分钟，大工程","这把我得认真","确实有点绕","等等，我在修仙","快好了，真的","盘了一大圈","别慌，在收尾","给我一首歌的时间","还没放弃…","这题真的硬…","我给跪了…","憋大招中","5分钟了，等值了","快了，真快了","PM说这个很急","这个需求很简单","能跑就别动","先上线再说"];

const THINKING_PHRASES_30S_EN = ["30s in, still thinking","This one's a thinker","Deeper than it looks","Getting warmer…","Still cooking","Brain on overtime","Not done yet","Almost there…","The gears are turning","One more sec","Loading 99%… again"];
const THINKING_PHRASES_1M_EN = ["1m in, still going","This is a tough one","Full brain power","1m, stay with me","Still grinding","Brain at full tilt","Almost…","Taking the scenic route","It's a marathon, not a sprint","The plot thickens"];
const THINKING_PHRASES_5M_EN = ["5m in, big brain energy","This is a marathon","Seriously deep now","Meditating on it","Slow and steady","Getting there","Worth the wait","One song later…","5 minutes of pure thought","Ascending to another plane"];

const THINKING_TIER_30S = 30_000;
const THINKING_TIER_1M = 60_000;
const THINKING_TIER_5M = 300_000;

const NIGHT_PHRASES_ZH = [
	"修仙中…","深夜冒泡","你也是夜猫子呀","月亮不睡我不睡","夜里脑子慢，谅解","晚安？还早呢","深夜盘东西",
	"熬夜冠军上线","困了，但能行","过了零点照样肝","夜猫子出没","深夜档营业","星星都睡了","凌晨还在盘",
	"深夜上线","凌晨部署","通宵了",
];
const NIGHT_PHRASES_EN = [
	"Night owl shift","Burning midnight oil","Past midnight, still going","The moon's out","Night grind",
	"Up late","Almost dawn","2AM thoughts","Red-eye shift","Who needs sleep anyway?",
];

const RARE_PHRASES_ZH = [
	"SSR！稀有彩蛋","UR 掉落","金色传说！","爆装备了","ssr 彩蛋出现","lol 中奖了","这把 ez","GG！闪耀",
	"稀有掉落确认","wow，出橙了","彩蛋砸脸","我承认，被帅到了","天选时刻","五星好评掉落","你发现了隐藏款",
	"触发隐藏对话","稀有帧","恭喜，这是稀有货","lol 你赚了","gg ez 彩蛋","欧气爆棚","这把不亏","真·金色传说",
	"彩蛋蹦出来了","sssr 隐藏","你解锁了稀有","SSR！","UR！","金色传说","gg","ez","暴击了","wink ~",
	"你发现我了","欧皇降临","隐藏款！","稀有度 MAX","一次过！","没bug","完美运行","测试全绿","这波在大气层",
];
const RARE_PHRASES_EN = [
	"SSR! Rare egg","Legendary drop!","Golden loot","You found the hidden one","Secret phrase unlocked",
	"Rarity MAX","Wink ~","You caught me","GG, shiny!","Five-star drop","Ez win","Gacha gods smiled on you",
];
const RARE_CHANCE = 1 / 150;

const FAIL_PHRASES_ZH = [
	"翻车了","哎呀","掉了","没跑通","摔了一跤","再来一次","这不对","出岔子了","不灵了","坏消息",
	"权限不对？","连不上？","404了","不太对","有点问题","再看看","没接住","漏了","重试一次",
	"我本地能跑啊","昨天还能跑","重启试试","清一下缓存","删了重装","你刷新一下","环境问题",
	"少了个分号","拼错了","没保存","又不是不能用","绷不住了","难绷",
];
const FAIL_PHRASES_EN = [
	"That failed","Oops","No dice","Didn't work","404: success not found","Retry?","Hmm, that's odd",
	"Sigh…","One more time","Works on my machine","Out of ideas, trying again","So close…",
];

const DONE_PHRASES_ZH = [
	"交差！","搞定，下一个","好了，收工","完成啦","交作业","结束，完美","完工咯","搞定啦","任务完成",
	"好了，歇会儿","搞定","收工","妥了","完事","交差","齐活","拿下","收工！","搞定收工","收！","完事！",
	"下一题","能跑！","没报错","过了","上线！","在我机器上能跑","稳了","6",
];
const DONE_PHRASES_EN = [
	"Done!","All set","Finished","That's that","Done and dusted","Mission complete","Sorted","Wrapped up",
	"Ship it!","Clean run","Nice","All green","Knocked out","Smooth sailing","Crushed it",
];

const CONTINUE_PHRASES_ZH = [
	"再来，again！","接着盘","继续整","again！走起","接着刚才的","续上，继续","再续一秒","继续继续",
	"继续…","好，接着来…","again","没断片","在修了在修了","马上好","还差一点","快好了",
];
const CONTINUE_PHRASES_EN = [
	"Again! Round two","Back at it","Continuing where we left off","Resuming…","One more time",
	"No memory loss here","Almost there","Picking back up",
];

const WAITING_PHRASES_ZH = [
	"呼叫模型…","模型在路上了","等它开口…","稍等，它有点慢","模型加载中","嗯…等它一下","它在组织语言",
	"等等我嘛","模型醒了么","等它伸懒腰","它打了个哈欠","模型：来了来了","等它出字","别急，在等","它磨蹭呢",
	"模型说等一下","等它滴一声","模型在咕噜","等它反应过来","嗯…等它","模型在喝水","它说再等一下",
	"等它喘口气","模型：快了快了","别急别急","来了来了","等它跑完","还在排队","马上出结果",
];
const WAITING_PHRASES_EN = [
	"Pinging the model…","Model inbound…","Waiting on the muse","Warming up…","Holding for a token…",
	"Brewing a response…","Just a sec","One moment…","Loading…","First token incoming…","Summoning tokens…",
	"Patiently waiting","Booting brain…","Waiting for the first token…",
];
const WAITING_PHRASE_TICKS = 15;

const WEEKEND_PHRASES_ZH = [
	"周末摸鱼中","周末也在！","放假也陪你","周末不关机","周末偷着盘","周末也在卷？","卷王你好","还在加班…",
	"周末限定皮肤","周六也营业","周日也接单","周末不放假","摸鱼限定版","周末模式 ON","周末hotfix","周末在修bug","周末上线",
];
const WEEKEND_PHRASES_EN = [
	"Weekend mode ON","Working on a weekend?","Saturday shift","Sunday grind","Weekend warrior","Still here on the weekend",
];

const COMPACT_PHRASES_ZH = [
	"压缩了一下","瘦了个身","腾出地方了","整理了下记忆","减负成功","释放了一波","清爽多了","瘦身完毕",
	"好多了","整理好了","清了一下缓存","重启了一下","GC了一下","释放了一波内存",
];
const COMPACT_PHRASES_EN = [
	"Compacted","Slimmed down","Made room","Memory tidied","Lighter now","All tidy","Cleared cache","GC'd",
];

const OVERFLOW_PHRASES_ZH = ["装不下了","太长了","超载了","爆了","兜不住了"];
const OVERFLOW_PHRASES_EN = ["It's full","Too long","Overloaded","Overflow!","Can't hold it all"];

const COMPACT_RETRY_PHRASES_ZH = ["马上重试","继续盘","接着来","再来","续上"];
const COMPACT_RETRY_PHRASES_EN = ["Retrying now","Carrying on","Again","Picking it back up"];

const TOOL_OPENING_PHRASES_ZH = ["想好了，上手","琢磨完了，动手","思路有了，开干","盘明白了，开工","脑内预演完毕","想清楚了，来"];
const TOOL_OPENING_PHRASES_EN = ["Figured it out, hands on","Plan set, going in","Thought it through, off we go","Done mulling, starting"];
const TOOL_OPENING_MS = 2500;

const HOLIDAY_PHRASES_ZH: Record<string, string[]> = {
	"01-01": ["新年快乐！","元旦快乐","新的一年，新的 bug","新年第一盘","开工大吉","新年第一行代码"],
	"02-14": ["情人节也在敲代码","代码才是真爱","今天不约会？","bug 也是 love","键盘就是玫瑰"],
	"04-01": ["愚人节快乐","这个 bug 是假的吧","小心假报错","今天谁骗我","❌ 骗你的，没报错"],
	"05-01": ["劳动节还在卷","劳动最光荣","打工人打工魂","卷王放假了？"],
	"06-01": ["儿童节快乐","谁还不是个宝宝","今天代码要写得可爱","🍭 宝宝模式"],
	"10-31": ["万圣节快乐","不给糖就捣蛋","🎃 南瓜来了","👻 代码也会吓人"],
	"12-24": ["平安夜快乐","圣诞老人来了","🎄 今晚写代码有礼物","平安夜也在盘"],
	"12-25": ["圣诞快乐","Merry Christmas","🎅 圣诞也陪你","圣诞限定彩蛋","🎄 麋鹿送代码"],
	"12-31": ["跨年夜","新年倒计时","今年最后一盘","🍾 准备跨年","明年见！"],
};
const HOLIDAY_PHRASES_EN: Record<string, string[]> = {
	"01-01": ["Happy New Year!","New year, new bugs","First grind of the year"],
	"02-14": ["Valentine's at the keyboard","Code is my true love","No date tonight?"],
	"04-01": ["April Fools!","That bug is fake, right?","Careful of fake errors"],
	"05-01": ["Labor Day grind","Still shipping on a holiday"],
	"06-01": ["Happy Children's Day","Write cute code today"],
	"10-31": ["Happy Halloween","Trick or treat","🎃 Pumpkins and code"],
	"12-24": ["Merry Christmas Eve","🎄 Gifts for coders too"],
	"12-25": ["Merry Christmas","🎅 Santa grinds too","🎄 Code under the tree"],
	"12-31": ["New Year's Eve","Countdown time","🍾 See you next year!"],
};

/** 农历春节文案（去除生肖年份硬编码，保持跨年通用） */
const LUNAR_NEW_YEAR_PHRASES_ZH = [
	"🧧 春节快乐！","过年还在写代码","红包拿来","新春快乐","拜年了","过年好","代码也拜个年",
	"🏮 新春大吉","🧨 欢欢喜喜过大年","年夜饭写代码","年味盘起来",
];
const LUNAR_NEW_YEAR_PHRASES_EN = [
	"🧧 Happy Lunar New Year!","Coding through the New Year","Red packets please","Gong Xi Fa Cai","New Year grind",
];
/** 公历日 → 春节标记（2025–2030） */
const LUNAR_NEW_YEAR_DAYS: Record<string, true> = {
	"2025-01-29": true, "2025-01-30": true, "2025-01-31": true, "2025-02-01": true, "2025-02-02": true, "2025-02-03": true, "2025-02-04": true,
	"2026-02-17": true, "2026-02-18": true, "2026-02-19": true, "2026-02-20": true, "2026-02-21": true, "2026-02-22": true, "2026-02-23": true,
	"2027-02-06": true, "2027-02-07": true, "2027-02-08": true, "2027-02-09": true, "2027-02-10": true, "2027-02-11": true, "2027-02-12": true,
	"2028-01-26": true, "2028-01-27": true, "2028-01-28": true, "2028-01-29": true, "2028-01-30": true, "2028-01-31": true, "2028-02-01": true,
	"2029-02-13": true, "2029-02-14": true, "2029-02-15": true, "2029-02-16": true, "2029-02-17": true, "2029-02-18": true, "2029-02-19": true,
	"2030-02-03": true, "2030-02-04": true, "2030-02-05": true, "2030-02-06": true, "2030-02-07": true, "2030-02-08": true, "2030-02-09": true,
};

const MODEL_QUIPS_ZH: Record<string, string[]> = {
	claude: ["Claude 来了","换 Claude 了","让 Claude 试试","Claude 出战","克劳德上线"],
	gpt: ["GPT 来了","换个 GPT","GPT 出战","GPT 值班","GPT 上班"],
	grok: ["Grok 来了","Grok 出战","Grok 硬核","Grok 上班","火星选手"],
	gemini: ["Gemini 来了","Gemini 出战","Google 选手","双子星","G 家选手"],
	deepseek: ["DeepSeek 来了","DeepSeek 出战","国产选手","深度求索","DS 上班"],
	haiku: ["Haiku 快枪手","Haiku 来了","短平快模式","俳句选手","Haiku 轻快"],
	sonnet: ["Sonnet 来了","Sonnet 出战","文采担当","十四行诗","Sonnet 文豪"],
	opus: ["Opus 来了","Opus 出战","放大招","巨作登场","Opus 主力"],
	flash: ["Flash 来了","闪电模式","快快快","快就完事了","光速模式"],
	pro: ["Pro 来了","Pro 出战","专业模式","满血版","Pro 拉满"],
	mini: ["Mini 来了","Mini 轻装上阵","小模型也够用","迷你选手","Mini 省流"],
};
const MODEL_QUIPS_EN: Record<string, string[]> = {
	claude: ["Claude is in","Switching to Claude","Claude takes the wheel","Claude reporting"],
	gpt: ["GPT is in","Switching to GPT","GPT on duty","GPT reporting"],
	grok: ["Grok is in","Grok takes over","Mars pilot on deck","Grok reporting"],
	gemini: ["Gemini is in","Gemini takes the wheel","Gemini reporting"],
	deepseek: ["DeepSeek is in","DeepSeek reporting","DS on duty"],
	haiku: ["Haiku in the fast lane","Haiku reporting","Short and snappy"],
	sonnet: ["Sonnet is in","The wordsmith","Sonnet reporting"],
	opus: ["Opus is in","The big guns","Full power mode"],
	flash: ["Flash is in","Lightning mode","Zoom zoom"],
	pro: ["Pro is in","Pro mode","Maxed out"],
	mini: ["Mini is in","Small but mighty","Lite mode"],
};

const THINKING_LEVEL_QUIPS_ZH: Record<string, string[]> = {
	off: ["思考关闭 · 直给模式", "关掉思考，直接出招"],
	minimal: ["轻量思考 · 省脑模式", "思考档位：minimal"],
	low: ["低档思考 · 轻快上阵", "思考档位：low"],
	medium: ["中档思考 · 稳扎稳打", "思考档位：medium"],
	high: ["深度思考 · 火力全开", "大脑超频 · high"],
	xhigh: ["极限思考 · 满血烧脑", "超级思考 · xhigh"],
};
const THINKING_LEVEL_QUIPS_EN: Record<string, string[]> = {
	off: ["Thinking off · direct mode", "No overthinking today"],
	minimal: ["Thinking: minimal · quick mode"],
	low: ["Thinking: low · light touch"],
	medium: ["Thinking: medium · balanced"],
	high: ["Thinking: high · deep focus"],
	xhigh: ["Thinking: xhigh · maximum brainpower"],
};

function holidayPhrase(lang: Lang, now: Date = new Date()): string | null {
	const mmdd = `${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
	const ymd = `${now.getFullYear()}-${mmdd}`;
	if (LUNAR_NEW_YEAR_DAYS[ymd]) {
		return pick(lang === "en" ? LUNAR_NEW_YEAR_PHRASES_EN : LUNAR_NEW_YEAR_PHRASES_ZH);
	}
	const pool = (lang === "en" ? HOLIDAY_PHRASES_EN : HOLIDAY_PHRASES_ZH)[mmdd];
	return pool ? pick(pool) : null;
}

function modelQuip(modelId: string, lang: Lang): string | null {
	const lower = modelId.toLowerCase();
	const quips = lang === "en" ? MODEL_QUIPS_EN : MODEL_QUIPS_ZH;
	for (const [key, pool] of Object.entries(quips)) {
		if (lower.includes(key)) return pick(pool);
	}
	return null;
}

function thinkingLevelQuip(level: string, lang: Lang, lively: boolean): string {
	if (!lively) {
		return lang === "en" ? `Thinking: ${level}` : `思考等级：${level}`;
	}
	const pool = (lang === "en" ? THINKING_LEVEL_QUIPS_EN : THINKING_LEVEL_QUIPS_ZH)[level];
	if (pool) return pick(pool);
	return lang === "en" ? `Thinking: ${level}` : `思考等级：${level}`;
}

const COMBO_THRESHOLD = 5;
const SLOW_TOOL_MS = 30_000;
const NARRATE_GRACE_MS = 5_000;
const NARRATE_MIN_MS = 2_000;
const NARRATION_MAX_COLUMNS = 80;

const NARRATE_INSTRUCTION_ZH =
	"[状态栏] 你有一个状态栏展示给用户。【必须】在每个步骤/子任务开始时（不只是调用工具前），在回复正文的最前面单独写一行：⏵ 你在做的具体事情（不超过20字），然后换行继续正常回复。整轮回复只写一行 ⏵，不要重复。信息为主——让人一眼知道你在干什么，风格自然、可以带点俏皮。例：⏵ 修复登录页样式、⏵ 查一下报错原因、⏵ 给补丁跑个验证。切换任务时必须更新。";

const NARRATE_INSTRUCTION_EN =
	"[Status line] You have a status line visible to the user. [Required] At the start of each step or subtask (not only before tool calls), write exactly one standalone line at the very beginning of your response: ⏵ a concrete description of what you are doing (20 words max), then continue with the normal response on the next line. Write only one ⏵ line per response and do not repeat it. Prioritize information so the user can understand the current work at a glance; keep the style natural and optionally playful. Examples: ⏵ Fixing the login page styles, ⏵ Investigating the error, ⏵ Running validation for the patch. Update it when the task changes.";

function narrateInstruction(lang: Lang): string {
	return lang === "en" ? NARRATE_INSTRUCTION_EN : NARRATE_INSTRUCTION_ZH;
}

const DOT_FRAMES = ["", " ·", " ··", " ···", " ··", " ·"];
const THINKING_PHRASE_TICKS = 15;
const RARE_PHRASE_TICKS = 45;

// ─── 模型自述解析（Issue #12 完整修复）& Markdown 渲染变换 ─────────

/** 句子/子句截断边界（保留 foo.ts、test.1.ts、v1.8.0、0.1.7-rc.2、README.MD 等点号标识） */
const SENTENCE_BOUNDARY_RE =
	/[。．!?！？;；]|(?<![\d.])(?<!\b(?:rc|RC|alpha|beta|pre|dev|rev|next|canary|v|V))\.(?=\d+(?!\d|\.(?:\d+\.)*[a-z]))|\.(?=\s|$|[A-Z][a-z]|I(?=['’]|\s|$)|\*\*|__|`|[\u3400-\u9fff])/;

/** 中→英无标点正文泄漏截断（保留 GitHub/TypeScript/Next.js 等技术词） */
const CJK_TO_EN_PROSE_RE =
	/([\u3400-\u9fff])(?:(I(?:'[a-z]+|’[a-z]+|\s+[a-z])|(?:Let|Now|Here|First|Next|Then|Sure|Okay|Alright|Wait|We|The|This|That|There|Based|Looking|Checking|Reading|Searching|Inspecting|Reviewing|Updating|Running|Fixing|Starting|Continuing|Before|After|Also|However|Finally|Note|Good|Great)(?:\s+[a-zA-Z'’]|[,:]))|\s+(?:Let me|Let's|Let’s|I'll|I’ll|I'm|I’m|I've|I’ve|I will|I need|I am|Here is|Here's|Here’s|Now let's|Now let’s|Now I'll|Now I’ll|First,|Next,)\b)/;

type NarrationExtraction = {
	hasMarker: boolean;
	status: string | null;
};

/**
 * 从流式缓冲提取最新行首 `⏵` 自述：
 * - 仅识别行首 `(?:^|\n)[ \t]*⏵`（忽略正文句中提及 `⏵`）；
 * - 若同行出现连续 `⏵`（无换行），取最后一个 `⏵` 段；
 * - 区分「无标记」与「仅收到 `⏵`/空白」避免复活旧自述；
 * - 在句子/子句、Markdown 格式与中→英正文泄漏边界安全截断，同时保留点号路径/版本号；
 * - 剥离全部 ANSI/OSC/控制字符并限制在 80 显示列宽内。
 */
function extractNarrationState(buffer: string): NarrationExtraction {
	const lineMatches = [...buffer.matchAll(/(?:^|\n)[ \t]*⏵([^\n]*)/g)];
	if (lineMatches.length === 0) return { hasMarker: false, status: null };
	const lastLinePayload = lineMatches[lineMatches.length - 1]![1] ?? "";
	const segments = lastLinePayload.split("⏵");
	const rawSegment = segments[segments.length - 1] ?? "";
	const sanitized = sanitizeFragment(rawSegment);
	if (!sanitized) return { hasMarker: true, status: null };

	let cut = sanitized;
	const boundary = cut.search(SENTENCE_BOUNDARY_RE);
	if (boundary >= 0) {
		cut = cut.slice(0, boundary);
	}
	const cjkLeak = CJK_TO_EN_PROSE_RE.exec(cut);
	if (cjkLeak && cjkLeak.index >= 0) {
		cut = cut.slice(0, cjkLeak.index + 1);
	}

	const bounded = cutToWidth(cut, NARRATION_MAX_COLUMNS)
		.replace(/[。．.!！,，、;；:：]+$/, "")
		.trim();
	return { hasMarker: true, status: bounded.length > 0 ? bounded : null };
}

/** 按换行边界与 UTF-16 代理对安全裁剪流式滚动缓冲，防止把行内 ⏵ 误提为行首 */
function trimStreamBuffer(text: string, limit = 2000): string {
	if (text.length <= limit) return text;
	const nl = text.indexOf("\n", text.length - limit);
	if (nl >= 0) return text.slice(nl + 1);
	let headEnd = Math.min(128, Math.floor(limit / 4));
	if (headEnd > 0) {
		const prevCode = text.charCodeAt(headEnd - 1);
		if (prevCode >= 0xd800 && prevCode <= 0xdbff) headEnd--;
	}
	let tailStart = Math.max(headEnd, text.length - (limit - headEnd));
	if (tailStart < text.length) {
		const startCode = text.charCodeAt(tailStart);
		if (startCode >= 0xdc00 && startCode <= 0xdfff) tailStart++;
	}
	return text.slice(0, headEnd) + text.slice(tailStart);
}

function extractNarration(buffer: string): string | null {
	return extractNarrationState(buffer).status;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;
const STANDALONE_NARRATION_LINE_RE = /^[ \t]*⏵(?:[ \t\u00a0].*)?$/;

/**
 * Display-only Markdown 变换（用于 PI 1.8 registerMarkdownTransformer）：
 * - `"show"`：原样保留
 * - `"dim"`：把代码块外的独立 `⏵` 行转为 Markdown 引用块 `> ⏵ ...`（使用主题 mdQuote 弱化展示）
 * - `"hide"`：隐藏代码块外的独立 `⏵` 行并清理多余空行（不动会话历史或 LLM 上下文）
 */
function transformNarrationMarkdown(markdown: string, display: NarrationDisplay): string {
	if (display === "show" || !markdown.includes("⏵")) return markdown;
	const lines = markdown.split(/\r?\n/);
	const out: string[] = [];
	let fenceChar: "`" | "~" | null = null;
	let fenceLen = 0;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		const fenceMatch = FENCE_OPEN_RE.exec(line);
		if (fenceChar === null) {
			if (fenceMatch) {
				fenceChar = fenceMatch[1]![0] as "`" | "~";
				fenceLen = fenceMatch[1]!.length;
				out.push(line);
				continue;
			}
		} else {
			const trimmed = line.trim();
			if (
				trimmed.length >= fenceLen &&
				trimmed[0] === fenceChar &&
				/^[`~]+$/.test(trimmed) &&
				trimmed.split("").every((c) => c === fenceChar)
			) {
				fenceChar = null;
				fenceLen = 0;
			}
			out.push(line);
			continue;
		}

		if (STANDALONE_NARRATION_LINE_RE.test(line)) {
			if (display === "hide") {
				continue;
			}
			// display === "dim"
			const trimmed = line.trim();
			out.push(`> ${trimmed}`);
			const next = lines[i + 1];
			if (next !== undefined && next.trim() !== "" && !next.trimStart().startsWith(">")) {
				out.push("");
			}
			continue;
		}
		out.push(line);
	}

	if (display === "hide") {
		while (out.length > 0 && out[0]!.trim() === "") out.shift();
		const compacted: string[] = [];
		let blankRun = 0;
		for (const line of out) {
			if (line.trim() === "") {
				blankRun++;
				if (blankRun <= 2) compacted.push(line);
			} else {
				blankRun = 0;
				compacted.push(line);
			}
		}
		return compacted.join("\n").trimEnd();
	}
	return out.join("\n");
}

// ─── 基础格式化函数 ───────────────────────────────────────────────

function pick<T>(arr: readonly T[]): T {
	return arr[Math.floor(Math.random() * arr.length)]!;
}

function pickDifferent<T>(arr: readonly T[], prev: T | null | undefined): T {
	if (arr.length <= 1) return arr[0]!;
	let next = pick(arr);
	let guard = 0;
	while (next === prev && guard++ < 8) next = pick(arr);
	return next;
}

/** 格式化毫秒为秒级可读时长 */
function fmtTime(ms: number): string {
	if (ms < 1000) return "0s";
	const s = Math.floor(ms / 1000);
	if (s < 60) return `${s}s`;
	const m = Math.floor(s / 60);
	const rs = s % 60;
	if (m < 60) return `${m}m${rs}s`;
	const h = Math.floor(m / 60);
	const rm = m % 60;
	return `${h}h${rm}m`;
}

/** 格式化工具/阶段时长：亚秒显示 ms（如 87ms），>=1s 走 fmtTime */
function fmtDuration(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) return "0ms";
	if (ms < 1000) return `${Math.floor(ms)}ms`;
	return fmtTime(ms);
}

/** 格式化成本（美元），根据量级选精度 */
function fmtCost(cost: number): string {
	if (cost <= 0) return "$0";
	if (cost < 0.001) return `$${cost.toFixed(5)}`;
	if (cost < 0.01) return `$${cost.toFixed(4)}`;
	if (cost < 1) return `$${cost.toFixed(3)}`;
	return `$${cost.toFixed(2)}`;
}

/** 格式化 token 数为紧凑表示 */
function fmtTokens(tokens: number): string {
	if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
	if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
	return String(tokens);
}

/** 流式 delta 没有 usage，只能按中英文字符粗估 token 数。 */
function estimateTokens(text: string): number {
	const compact = text.replace(/\s/g, "");
	if (!compact) return 0;
	const cjkCount = (compact.match(/[\u3400-\u9fff]/g) ?? []).length;
	return Math.max(1, Math.ceil(cjkCount * 1.5 + (compact.length - cjkCount) / 4));
}

function isSubagentTool(toolName: string): boolean {
	return /^(subagent|agent|task)$/i.test(toolName.trim());
}

function actionFor(toolName: string, lang: Lang): string {
	const n = toolName.trim();
	const map = lang === "en" ? ACTION_MAP_EN : ACTION_MAP_ZH;
	for (const { test, actions } of map) {
		if (test.test(n)) return pick(actions);
	}
	if (/^mcp__|__/.test(n) || n.toLowerCase().startsWith("mcp")) {
		return pick(lang === "en" ? ["Calling MCP", "Running tool", "Calling service"] : ["调个工具", "喊外援", "接一下"]);
	}
	return pick(lang === "en" ? FALLBACK_ACTIONS_EN : FALLBACK_ACTIONS_ZH);
}

// ─── 工具进度与 ETA ───────────────────────────────────────────────

const STAGE_PATTERN = /^(?:step|stage|phase|downloading|uploading|building|testing|installing|fetching|compiling|rendering|deploying|processing|extracting|loading|waiting|步骤|阶段|下载|上传|构建|测试|安装|拉取|编译|渲染|部署|处理|解压|加载|等待)(?:\b|[：:\s]|$)/i;

/** 0 < value < 1 视作小数比例（0.42 → 42%）；整数 1 视作 1%，不再误判为 100% */
function rawPercentNumber(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
	const percent = value > 0 && value < 1 ? value * 100 : value;
	if (percent > 100) return null;
	return Math.round(percent);
}

function asPercent(value: unknown): string | null {
	const p = rawPercentNumber(value);
	return p == null ? null : `${p}%`;
}

function extractTextFromPartialResult(result: Record<string, unknown>): string {
	const content = Array.isArray(result.content) ? result.content : [];
	return stripTerminal(
		content
			.filter((part): part is { type: string; text: string } =>
				!!part && typeof part === "object" && (part as Record<string, unknown>).type === "text" && typeof (part as Record<string, unknown>).text === "string")
			.map((part) => part.text)
			.join("\n"),
	);
}

function extractPercentFromText(text: string): number | null {
	if (!text.trim()) return null;
	const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
	for (let i = lines.length - 1; i >= 0; i--) {
		const matches = [...lines[i]!.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)];
		for (let j = matches.length - 1; j >= 0; j--) {
			const value = Number(matches[j]![1]);
			if (value >= 0 && value <= 100) return Math.round(value);
		}
	}
	return null;
}

function extractToolProgress(partialResult: unknown): string | null {
	if (!partialResult || typeof partialResult !== "object") return null;
	const result = partialResult as Record<string, unknown>;
	const details = result.details && typeof result.details === "object"
		? result.details as Record<string, unknown>
		: {};

	for (const source of [details, result]) {
		for (const key of ["percent", "percentage", "progressPercent"]) {
			const percent = asPercent(source[key]);
			if (percent) return percent;
		}
		const progress = source.progress;
		const directProgress = asPercent(progress);
		if (directProgress) return directProgress;
		if (progress && typeof progress === "object") {
			const p = progress as Record<string, unknown>;
			const direct = asPercent(p.percent ?? p.percentage);
			if (direct) return direct;
			const current = typeof p.current === "number" ? p.current : p.completed;
			const total = p.total;
			if (typeof current === "number" && typeof total === "number" && total > 0) {
				return `${Math.min(100, Math.max(0, Math.round((current / total) * 100)))}%`;
			}
		}
		for (const key of ["stage", "phase", "status", "message"]) {
			const value = source[key];
			if (typeof value === "string" && value.trim()) return short(value, 36);
		}
	}

	const text = extractTextFromPartialResult(result);
	if (!text.trim()) return null;
	const textPct = extractPercentFromText(text);
	if (textPct != null) return `${textPct}%`;
	const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
	const last = lines.at(-1);
	return last && STAGE_PATTERN.test(last) ? short(last, 36) : null;
}

/** 提取 0–100 的整数百分比（支持结构化字段与文本流百分比），供 ETA 推算 */
function extractToolPercent(partialResult: unknown): number | null {
	if (!partialResult || typeof partialResult !== "object") return null;
	const result = partialResult as Record<string, unknown>;
	const details = result.details && typeof result.details === "object"
		? result.details as Record<string, unknown>
		: {};
	for (const source of [details, result]) {
		for (const key of ["percent", "percentage", "progressPercent"]) {
			const p = rawPercentNumber(source[key]);
			if (p != null) return p;
		}
		const direct = rawPercentNumber(source.progress);
		if (direct != null) return direct;
		if (source.progress && typeof source.progress === "object") {
			const p = source.progress as Record<string, unknown>;
			const direct2 = rawPercentNumber(p.percent ?? p.percentage);
			if (direct2 != null) return direct2;
			const current = typeof p.current === "number" ? p.current : p.completed;
			const total = p.total;
			if (typeof current === "number" && typeof total === "number" && total > 0) {
				return Math.min(100, Math.max(0, Math.round((current / total) * 100)));
			}
		}
	}
	return extractPercentFromText(extractTextFromPartialResult(result));
}

/** 工具 ETA：<1s 不估算噪声；>=60s 用 fmtTime 格式化 */
function toolEtaText(tool: { percent: number | null; startedAt: number; pausedMs: number }, lang: Lang, nowMs: number = Date.now()): string {
	if (tool.percent == null || tool.percent <= 0 || tool.percent >= 100) return "";
	const elapsedMs = Math.max(0, nowMs - tool.startedAt - tool.pausedMs);
	if (elapsedMs < 1000) return "";
	const remainingMs = (elapsedMs * (100 - tool.percent)) / tool.percent;
	const roundedMs = Math.max(1000, Math.round(remainingMs / 1000) * 1000);
	const formatted = fmtTime(roundedMs);
	return lang === "en" ? ` · ~${formatted} left` : ` · 还剩~${formatted}`;
}

function basename(p: string): string {
	const norm = p.replace(/\\/g, "/");
	const i = norm.lastIndexOf("/");
	return i >= 0 ? norm.slice(i + 1) : norm;
}

function mcpDetail(args: Record<string, unknown>): string {
	const pickStr = (...ks: string[]) => {
		for (const k of ks) {
			const v = args[k];
			if (typeof v === "string" && v.trim()) return sanitizeFragment(v);
		}
		return "";
	};
	const action = pickStr("action");
	if (action) return short(action, 28);
	const tool = pickStr("tool");
	const server = pickStr("server");
	if (tool) return short(server ? `${server}/${tool}` : tool, 36);
	const connect = pickStr("connect");
	if (connect) return short(`connect ${connect}`, 36);
	const describe = pickStr("describe");
	if (describe) return short(describe, 36);
	if (server) return short(server, 36);
	return short(pickStr("search"), 36);
}

function codemodeSnippet(code: string): string {
	for (const rawLine of code.split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (!trimmed) continue;
		if (trimmed.startsWith("// @options:")) continue;
		const cleaned = trimmed.replace(/^\/\/\s*/, "").trim();
		if (cleaned) return short(cleaned, 36);
	}
	return "";
}

function detailFor(toolName: string, args: unknown): string {
	if (!args || typeof args !== "object") {
		const base = toolName.includes("__") ? toolName.split("__").pop()! : toolName;
		return base === toolName ? "" : short(base, 28);
	}
	const a = args as Record<string, unknown>;
	const str = (...keys: string[]): string => {
		for (const k of keys) {
			const v = a[k];
			if (typeof v === "string" && v.trim()) return sanitizeFragment(v);
		}
		return "";
	};

	const n = toolName.toLowerCase();
	if (n === "mcp" || n.startsWith("mcp__") || n.includes("__")) {
		const md = mcpDetail(a);
		if (md) return md;
		// Fall through to path/command/query/url/name when MCP-specific fields are absent.
	}

	if (n === "codemode" || n === "code_mode") {
		const desc = str("description", "purpose", "summary", "task");
		if (desc) return short(desc, 36);
		if (typeof a.code === "string" && a.code.trim()) {
			const snippet = codemodeSnippet(a.code);
			if (snippet) return snippet;
		}
	}

	if (n === "tool_search" || n === "search_tools") {
		const q = str("query", "namespace", "name");
		if (q) return short(q, 36);
	}

	const filePath = str("path", "file", "file_path", "filepath", "target");
	if (filePath) {
		const show = measureWidth(filePath) > 42 ? basename(filePath) : filePath;
		return short(show, 42);
	}
	const cmd = str("command", "cmd", "cmdline");
	if (cmd) return short(cmd, 44);
	const pattern = str("pattern", "query", "search");
	if (pattern) return short(pattern, 40);
	const url = str("url");
	if (url) return short(url, 40);
	const prompt = str("prompt", "description");
	if (/subagent|agent|task/i.test(toolName)) {
		const desc = str("description");
		if (desc) return short(desc, 32);
		if (prompt) return short(prompt, 40);
	}
	const name = str("name", "server", "tool", "id", "goal");
	if (name) return short(name, 32);

	const base = toolName.includes("__") ? toolName.split("__").pop()! : toolName;
	return base === toolName ? "" : short(base, 28);
}

function summarize(toolName: string, args: unknown, lang: Lang, customActions?: Record<string, string[]>): string {
	const normalizedName = toolName.trim().toLowerCase();
	const customAction = customActions
		? Object.entries(customActions).find(([name]) => name.toLowerCase() === normalizedName)?.[1]
		: undefined;
	const action = customAction ? pick(customAction) : actionFor(toolName, lang);
	const detail = detailFor(toolName, args);
	if (!detail) return action;
	return `${action} ${detail}`;
}

function plainLabel(toolName: string, args: unknown): string {
	const detail = detailFor(toolName, args);
	return detail ? `${toolName} ${detail}` : toolName;
}

// ─── 星辉扫过 & 炫彩流光（适配暗/亮主题、真彩/非真彩、\x1b[39m）──

function hexToRgb(hex: string): [number, number, number] {
	const h = hex.replace("#", "");
	return [
		parseInt(h.slice(0, 2), 16),
		parseInt(h.slice(2, 4), 16),
		parseInt(h.slice(4, 6), 16),
	];
}

function lightenRgb(r: number, g: number, b: number, amount: number): [number, number, number] {
	return [
		Math.min(255, Math.round(r + (255 - r) * amount)),
		Math.min(255, Math.round(g + (255 - g) * amount)),
		Math.min(255, Math.round(b + (255 - b) * amount)),
	];
}

function darkenRgb(r: number, g: number, b: number, amount: number): [number, number, number] {
	return [
		Math.max(0, Math.round(r * (1 - amount))),
		Math.max(0, Math.round(g * (1 - amount))),
		Math.max(0, Math.round(b * (1 - amount))),
	];
}

function blend(c1: [number, number, number], c2: [number, number, number], t: number): [number, number, number] {
	return [
		Math.round(c1[0] + (c2[0] - c1[0]) * t),
		Math.round(c1[1] + (c2[1] - c1[1]) * t),
		Math.round(c1[2] + (c2[2] - c1[2]) * t),
	];
}

function isTrueColorContext(ctx?: ExtensionContext): boolean {
	const theme = ctx?.ui?.theme as { getColorMode?: () => string } | undefined;
	if (theme && typeof theme.getColorMode === "function") {
		return theme.getColorMode() === "truecolor";
	}
	return true;
}

function isLightAppearance(ctx?: ExtensionContext): boolean {
	const theme = ctx?.ui?.theme as { appearance?: string } | undefined;
	return theme?.appearance === "light";
}

/** 从主题 accent 提取 RGB hex（带 per-theme/appearance/colorMode 缓存） */
let lastThemeRef: unknown = null;
let lastThemeCacheKey = "";
let lastCachedAccentHex: string | null = null;

function accentHexOf(ctx: ExtensionContext): string | null {
	const theme = ctx.ui.theme as {
		fg: (c: string, t: string) => string;
		name?: string;
		appearance?: string;
		getColorMode?: () => string;
	};
	const mode = typeof theme.getColorMode === "function" ? theme.getColorMode() : "";
	if (mode && mode !== "truecolor") {
		lastThemeRef = theme;
		lastThemeCacheKey = `${theme.name ?? ""}|${theme.appearance ?? ""}|${mode}`;
		lastCachedAccentHex = null;
		return null;
	}
	const key = `${theme.name ?? ""}|${theme.appearance ?? ""}|${mode}`;
	if (theme === lastThemeRef && key === lastThemeCacheKey) {
		return lastCachedAccentHex;
	}
	const sample = theme.fg("accent", "█");
	const m = sample.match(/\x1b\[38;2;(\d+);(\d+);(\d+)m/);
	const hex = m
		? [m[1]!, m[2]!, m[3]!].map((v) => parseInt(v, 10).toString(16).padStart(2, "0")).join("")
		: null;
	lastThemeRef = theme;
	lastThemeCacheKey = key;
	lastCachedAccentHex = hex;
	return hex;
}

const SHIMMER_BAND = 4;

/** 光带扫过 text：使用 \x1b[39m（不破坏背景色），亮主题向深色对比，非真彩回退 theme.fg */
function shimmer(text: string, frame: number, baseHex: string | null, ctx: ExtensionContext): string {
	if (!baseHex || !isTrueColorContext(ctx)) return ctx.ui.theme.fg("accent", text);
	const base = hexToRgb(baseHex);
	const hi = isLightAppearance(ctx)
		? darkenRgb(base[0], base[1], base[2], 0.45)
		: lightenRgb(base[0], base[1], base[2], 0.45);
	const chars = splitGraphemes(text);
	const total = chars.length + SHIMMER_BAND * 2;
	const pos = frame % total;
	let out = "";
	for (let i = 0; i < chars.length; i++) {
		const dist = Math.abs(i - pos);
		const t = Math.max(0, 1 - dist / SHIMMER_BAND);
		const c = blend(base, hi, t);
		out += `\x1b[38;2;${c[0]};${c[1]};${c[2]}m${chars[i]}\x1b[39m`;
	}
	return out;
}

/** 炫彩流光：使用 \x1b[22;39m / \x1b[24m（不破坏背景色），适配亮主题与非真彩终端 */
function rainbowShimmer(text: string, frame: number, ctx?: ExtensionContext): string {
	const SPARKLES = [`✦${TE}`, `✧${TE}`, `✶${TE}`, `✷${TE}`, `✦${TE}`, `✧${TE}`];
	const sparkle = SPARKLES[Math.floor(frame / 2) % SPARKLES.length]!;
	if (ctx && (!isTrueColorContext(ctx) || accentHexOf(ctx) === null)) {
		const styled = `${sparkle} ${text} ${sparkle}`;
		return ctx.ui.theme.fg("accent", ctx.ui.theme.bold(styled));
	}
	const light = isLightAppearance(ctx);
	const chars = splitGraphemes(text);
	const len = chars.length;
	const goldL = light
		? 0.38 + Math.sin(frame * 0.25) * 0.08
		: 0.55 + Math.sin(frame * 0.25) * 0.15;
	const [gr, gg, gb] = hslToRgb(46, 0.95, goldL);
	const gold = `\x1b[1;38;2;${gr};${gg};${gb}m${sparkle}\x1b[22;39m`;

	let out = `${gold} `;
	const sweep = ((frame * 0.8) % (len + 10)) - 5;
	for (let i = 0; i < len; i++) {
		const hue = (i * 26 + frame * 7) % 360;
		const wave = Math.sin(i * 0.7 - frame * 0.3) * (light ? 0.06 : 0.11);
		const breathe = Math.sin(frame * 0.13) * (light ? 0.03 : 0.05);
		const glow = Math.max(0, 1 - Math.abs(i - sweep) / 2.2);
		const l = light
			? Math.min(0.52, Math.max(0.24, 0.38 + wave + breathe - glow * 0.12))
			: Math.min(0.88, Math.max(0.4, 0.56 + wave + breathe + glow * 0.3));
		const [r, g, b] = hslToRgb(hue, 0.92, l);
		const hasUnderline = glow > 0.55;
		const underlineOn = hasUnderline ? "\x1b[4m" : "";
		const underlineOff = hasUnderline ? "\x1b[24m" : "";
		out += `${underlineOn}\x1b[1;38;2;${r};${g};${b}m${chars[i]}${underlineOff}\x1b[22;39m`;
	}
	return `${out} ${gold}`;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const c = (1 - Math.abs(2 * l - 1)) * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = l - c / 2;
	let r = 0, g = 0, b = 0;
	if (h < 60) { r = c; g = x; }
	else if (h < 120) { r = x; g = c; }
	else if (h < 180) { g = c; b = x; }
	else if (h < 240) { g = x; b = c; }
	else if (h < 300) { r = x; b = c; }
	else { r = c; b = x; }
	return [
		Math.round((r + m) * 255),
		Math.round((g + m) * 255),
		Math.round((b + m) * 255),
	];
}

// ─── 扩展主体常量与类型 ───────────────────────────────────────────

const ROTATE_MS = 1200;
const TICK_MS = 170;
const SHOW_ELAPSED_AFTER_MS = 2500;
const QUEUE_ITEM_MS = 1000;
const LAST_STICKY_MS = 3000;
const FAST_TOOL_MS = 1500;
const QUEUE_MAX = 6;

type ActiveTool = {
	id: string;
	name: string;
	label: string;
	progress: string | null;
	percent: number | null;
	isGit: boolean;
	startedAt: number;
	pausedMs: number;
	isSubagent: boolean;
};

type NestedTool = {
	id: string;
	parentId: string;
	name: string;
	label: string;
	progress: string | null;
	percent: number | null;
	startedAt: number;
};

type DoneItem = {
	label: string;
	isError: boolean;
	durationMs: number;
};

type UsageLike = {
	input?: number;
	output?: number;
	cacheRead?: number;
	cacheWrite?: number;
	reasoning?: number;
	cost?: { total?: number };
};

export const __testing = {
	asPercent,
	budgetWorkingLine,
	cutToWidth,
	detailFor,
	extractNarration,
	extractNarrationState,
	extractToolPercent,
	extractToolProgress,
	fmtCost,
	fmtDuration,
	fmtTime,
	fmtTokens,
	isGitTool,
	normalizeThresholds,
	parseConfigObject,
	rainbowShimmer,
	resolveLang,
	sanitizeFragment,
	shimmer,
	short,
	splitGraphemes,
	stripTerminal,
	toolEtaText,
	transformNarrationMarkdown,
	trimStreamBuffer,
	LUNAR_NEW_YEAR_PHRASES_ZH,
	FALLBACK_ACTIONS_ZH,
	FRAME_PRESETS,
};

export default function (pi: ExtensionAPI) {
	const active = new Map<string, ActiveTool>();
	const nestedActive = new Map<string, NestedTool>();
	const doneQueue: DoneItem[] = [];
	let showingDone: { item: DoneItem; startedAt: number } | null = null;
	let lastSticky: { item: DoneItem; endedAt: number } | null = null;
	let busy = false;

	let debugLogWrites = 0;
	const dbg = (event: string, data?: Record<string, unknown>) => {
		if (!config.debugLog) return;
		try {
			const p = debugLogPath();
			const line = JSON.stringify({ t: Date.now(), event, ...data }) + "\n";
			if (debugLogWrites++ % 16 === 0) {
				try {
					if (fs.statSync(p).size + Buffer.byteLength(line, "utf8") > DEBUG_LOG_MAX_BYTES) {
						fs.writeFileSync(p, "", "utf8");
					}
				} catch {}
			}
			fs.appendFileSync(p, line, "utf8");
		} catch {}
	};

	let toolCount = 0;
	let narratedStatus: string | null = null;
	let narratedAtMs = 0;
	let lastActivityMs = 0;
	let recentText = "";
	let streamingToolCallName: string | null = null;
	let wasAborted = false;
	let firstTokenSeen = false;
	let outputTokens = 0;
	let thinkingMs = 0;
	let toolMs = 0;
	let lastClockMs = 0;
	let streak = 0;
	let lastToolEndMs = 0;
	let weekendShown = false;
	let tickTimer: ReturnType<typeof setInterval> | null = null;
	let tick = 0;
	let rotateIdx = 0;

	let rawConfig: Record<string, unknown> = {};
	let configReadError: string | null = null;
	let config: Config;
	{
		const initial = readConfig();
		config = initial.cfg;
		rawConfig = initial.raw;
		configReadError = initial.error ?? null;
	}

	const activeLang = (): Lang => resolveLang(config.lang);
	const tr = (zh: string, en: string): string => (activeLang() === "en" ? en : zh);

	const persistConfig = (next: Config, ctx: ExtensionContext): boolean => {
		const normalized = normalizeThresholds(next);
		try {
			writeConfig(normalized, rawConfig);
			config = normalized;
			rawConfig = { ...unknownRawKeys(rawConfig), ...normalized };
			configReadError = null;
			return true;
		} catch (error) {
			ctx.ui.notify(tr(`配置保存失败：${errorText(error)}`, `Failed to save config: ${errorText(error)}`), "error");
			return false;
		}
	};

	const featureOn = (name: string): boolean => {
		const explicit = config.features?.[name];
		if (typeof explicit === "boolean") return explicit;
		if (name === "cost") return true;
		if (name === "contextHud") return false;
		return config.mode !== "minimal";
	};

	let accentHex: string | null = null;
	let thinkingPhrase: string | null = null;
	let thinkingPhraseTick = 0;
	let isRarePhrase = false;
	let waitingPhrase: string | null = null;
	let waitingPhraseTick = 0;
	let agentStartMs = 0;
	let firstToolStartedAt = 0;
	let toolOpeningText: string | null = null;

	// Task-level elapsed across followUp / steer interjections
	let taskActive = false;
	let taskStartedAt = 0;
	let taskPausedMs = 0;
	let taskToolCount = 0;
	let taskThinkingMs = 0;
	let taskToolMs = 0;
	let queuedInputs = 0;

	// Blocking UI prompt awareness (ui_prompt_start / ui_prompt_end)
	let uiPromptDepth = 0;
	let uiPromptKind: UIPromptKind | null = null;
	let uiPromptPausedAt = 0;
	let uiPromptPausedTotalMs = 0;

	let doneTimer: ReturnType<typeof setTimeout> | null = null;
	let modelTimer: ReturnType<typeof setTimeout> | null = null;
	let continueUntil = 0;
	let contextPct: number | null = null;
	let contextWarnPct: number | null = null;
	let lastContextCheckMs = 0;
	let resolvedPreset: string | null = null;
	let sessionStartMs = 0;
	let currentModelId = "";
	let tokBucket = 0;
	let tokBucketStartMs = 0;
	let lastTextDeltaMs = 0;
	let currentTps = 0;
	let holidayShown = false;
	let sessionActiveMs = 0;
	let workRemindCount = 0;
	let pendingStopReason: string | undefined;
	let subagentTotal = 0;
	let maxStreak = 0;

	let turnCost = 0;
	let turnInputTokens = 0;
	let turnOutputTokens = 0;
	let turnCacheRead = 0;
	let turnCacheWrite = 0;
	let turnReasoningTokens = 0;
	let sessionCost = 0;
	let sessionInputTokens = 0;
	let sessionOutputTokens = 0;
	let sessionCacheRead = 0;
	let sessionCacheWrite = 0;
	let sessionReasoningTokens = 0;

	const seenMessageTs = new Set<number>();
	const seenToolResultIds = new Set<string>();
	const seenCompactionIds = new Set<string>();
	const seenUsageEntryIds = new Set<string>();
	const unkeyedLiveUsage = new Map<string, number>();
	let seenLiveObjects = new WeakSet<object>();

	function usageSignature(usage: UsageLike): string {
		const cost = typeof usage.cost?.total === "number" && Number.isFinite(usage.cost.total) ? usage.cost.total : 0;
		const input = typeof usage.input === "number" && Number.isFinite(usage.input) ? usage.input : 0;
		const output = typeof usage.output === "number" && Number.isFinite(usage.output) ? usage.output : 0;
		const cacheRead = typeof usage.cacheRead === "number" && Number.isFinite(usage.cacheRead) ? usage.cacheRead : 0;
		const cacheWrite = typeof usage.cacheWrite === "number" && Number.isFinite(usage.cacheWrite) ? usage.cacheWrite : 0;
		const reasoning = typeof usage.reasoning === "number" && Number.isFinite(usage.reasoning) ? usage.reasoning : 0;
		return `${input}|${output}|${cacheRead}|${cacheWrite}|${reasoning}|${cost}`;
	}

	function recordUnkeyedLiveUsage(kind: "assistant" | "compaction" | "toolResult", sig: string): void {
		const key = `${kind}:${sig}`;
		unkeyedLiveUsage.set(key, (unkeyedLiveUsage.get(key) ?? 0) + 1);
	}

	function consumeUnkeyedLiveUsage(kind: "assistant" | "compaction" | "toolResult", sig: string): boolean {
		const key = `${kind}:${sig}`;
		const count = unkeyedLiveUsage.get(key) ?? 0;
		if (count <= 0) return false;
		if (count === 1) unkeyedLiveUsage.delete(key);
		else unkeyedLiveUsage.set(key, count - 1);
		return true;
	}

	const UNSET_WORKING = Symbol("unset-working");
	let lastEmittedWorking: string | undefined | symbol = UNSET_WORKING;
	let lastAppliedFramesKey = "";

	function addUsageTotals(usage: UsageLike, addToTurn: boolean): void {
		const cost = typeof usage.cost?.total === "number" && Number.isFinite(usage.cost.total) ? usage.cost.total : 0;
		const input = typeof usage.input === "number" && Number.isFinite(usage.input) ? usage.input : 0;
		const output = typeof usage.output === "number" && Number.isFinite(usage.output) ? usage.output : 0;
		const cacheRead = typeof usage.cacheRead === "number" && Number.isFinite(usage.cacheRead) ? usage.cacheRead : 0;
		const cacheWrite = typeof usage.cacheWrite === "number" && Number.isFinite(usage.cacheWrite) ? usage.cacheWrite : 0;
		const reasoning = typeof usage.reasoning === "number" && Number.isFinite(usage.reasoning) ? usage.reasoning : 0;

		sessionCost += cost;
		sessionInputTokens += input;
		sessionOutputTokens += output;
		sessionCacheRead += cacheRead;
		sessionCacheWrite += cacheWrite;
		sessionReasoningTokens += reasoning;

		if (addToTurn) {
			if (output > 0) outputTokens += output;
			turnCost += cost;
			turnInputTokens += input;
			turnOutputTokens += output;
			turnCacheRead += cacheRead;
			turnCacheWrite += cacheWrite;
			turnReasoningTokens += reasoning;
		}
	}

	/** 从 sessionManager.getEntries() 同步 UsageEntry（pi.appendUsage）、toolResult.usage 与 compaction.usage */
	function reconcileSessionUsage(ctx: ExtensionContext, addToTurn: boolean): void {
		const entries = ctx.sessionManager?.getEntries?.();
		if (!Array.isArray(entries)) return;
		for (let idx = 0; idx < entries.length; idx++) {
			const rawEntry = entries[idx];
			if (!rawEntry || typeof rawEntry !== "object") continue;
			const entry = rawEntry as unknown as Record<string, unknown>;
			const id = typeof entry.id === "string" ? entry.id : "";
			if (entry.type === "usage") {
				if (entry.usage && typeof entry.usage === "object") {
					const sig = usageSignature(entry.usage as UsageLike);
					const usageKey = id || `usage@#${idx}:${sig}`;
					if (seenUsageEntryIds.has(usageKey)) continue;
					seenUsageEntryIds.add(usageKey);
					addUsageTotals(entry.usage as UsageLike, addToTurn);
				}
			} else if (entry.type === "compaction") {
				if (entry.usage && typeof entry.usage === "object") {
					const sig = usageSignature(entry.usage as UsageLike);
					const compKey = id || `compaction@#${idx}:${sig}`;
					if (seenCompactionIds.has(compKey)) continue;
					seenCompactionIds.add(compKey);
					if (consumeUnkeyedLiveUsage("compaction", sig)) continue;
					addUsageTotals(entry.usage as UsageLike, addToTurn);
				}
			} else if (entry.type === "message" && entry.message && typeof entry.message === "object") {
				const msg = entry.message as Record<string, unknown>;
				if (msg.role === "assistant" && msg.usage && typeof msg.usage === "object") {
					const sig = usageSignature(msg.usage as UsageLike);
					if (typeof msg.timestamp === "number") {
						if (seenMessageTs.has(msg.timestamp)) continue;
						seenMessageTs.add(msg.timestamp);
					} else {
						const msgKey = id ? `msg:${id}` : `msg@#${idx}:${sig}`;
						if (seenUsageEntryIds.has(msgKey)) continue;
						seenUsageEntryIds.add(msgKey);
					}
					if (consumeUnkeyedLiveUsage("assistant", sig)) continue;
					addUsageTotals(msg.usage as UsageLike, addToTurn);
				} else if (msg.role === "toolResult" && msg.usage && typeof msg.usage === "object") {
					const sig = usageSignature(msg.usage as UsageLike);
					const rawCallId = typeof msg.toolCallId === "string" ? msg.toolCallId : "";
					const callKey = rawCallId || (id ? `tr:${id}` : `tr@#${idx}:${sig}`);
					if (seenToolResultIds.has(callKey)) continue;
					seenToolResultIds.add(callKey);
					if (consumeUnkeyedLiveUsage("toolResult", sig)) continue;
					addUsageTotals(msg.usage as UsageLike, addToTurn);
				}
			}
		}
	}

	function flushClock(now: number = Date.now()): void {
		if (!busy || uiPromptDepth > 0) {
			lastClockMs = now;
			return;
		}
		if (lastClockMs <= 0) {
			lastClockMs = now;
			return;
		}
		const dt = Math.max(0, now - lastClockMs);
		lastClockMs = now;
		if (dt === 0) return;
		if (active.size > 0) {
			toolMs += dt;
			if (taskActive) taskToolMs += dt;
		} else {
			thinkingMs += dt;
			if (taskActive) taskThinkingMs += dt;
		}
		sessionActiveMs += dt;
	}

	function activePausedTotalMs(now: number): number {
		return uiPromptPausedTotalMs + (uiPromptDepth > 0 && uiPromptPausedAt > 0 ? Math.max(0, now - uiPromptPausedAt) : 0);
	}

	function activeTaskElapsedMs(now: number): number {
		const anchor = taskActive && taskStartedAt > 0 ? taskStartedAt : agentStartMs;
		if (anchor <= 0) return 0;
		const paused = taskActive && taskStartedAt > 0
			? taskPausedMs + (uiPromptDepth > 0 && uiPromptPausedAt > 0 ? Math.max(0, now - uiPromptPausedAt) : 0)
			: activePausedTotalMs(now);
		return Math.max(0, now - anchor - paused);
	}

	function uiWaitingText(): string {
		if (activeLang() === "en") return "Waiting for your input…";
		switch (uiPromptKind) {
			case "select":
				return "等待你选择…";
			case "input":
			case "editor":
				return "等待你输入…";
			default:
				return "等待你确认…";
		}
	}

	function setWorkingAndEmit(ctx: ExtensionContext, msg: string | undefined) {
		const cols = (ctx.ui as { terminal?: { columns?: number } })?.terminal?.columns ?? process.stdout?.columns;
		const budgeted = msg !== undefined ? budgetWorkingLine(msg, cols) : undefined;
		if (budgeted === lastEmittedWorking) return;
		lastEmittedWorking = budgeted;
		ctx.ui.setWorkingMessage(budgeted);
		pi.events?.emit("working-activity:status", {
			text: budgeted ? stripTerminal(budgeted) : null,
		});
	}

	const applyFrames = (ctx: ExtensionContext, force = false) => {
		if (config.frames === "random") {
			if (!resolvedPreset) {
				resolvedPreset = pick(Object.keys(FRAME_PRESETS));
			}
		} else {
			resolvedPreset = config.frames;
		}
		const preset = FRAME_PRESETS[resolvedPreset] ?? FRAME_PRESETS[DEFAULT_PRESET]!;
		const frames = preset.frames.map((f) => ctx.ui.theme.fg("accent", f));
		const key = `${resolvedPreset}|${preset.intervalMs}|${frames.join("\u0000")}`;
		if (!force && key === lastAppliedFramesKey) return;
		lastAppliedFramesKey = key;
		ctx.ui.setWorkingIndicator({ frames, intervalMs: preset.intervalMs });
	};

	const refreshContextUsage = (ctx: ExtensionContext, now: number, force = false) => {
		const warnAt = config.contextWarnAt ?? 80;
		const dangerAt = config.contextDangerAt ?? 95;
		const needCheck = warnAt > 0 || dangerAt > 0 || featureOn("contextHud");
		if (!needCheck) {
			contextPct = null;
			contextWarnPct = null;
			return;
		}
		if (!force && lastContextCheckMs > 0 && now - lastContextCheckMs <= 3000) return;
		lastContextCheckMs = now;
		const pct = ctx.getContextUsage()?.percent;
		if (typeof pct === "number" && Number.isFinite(pct)) {
			const rounded = Math.round(pct);
			contextPct = rounded;
			const triggeredDanger = dangerAt > 0 && rounded >= dangerAt;
			const triggeredWarn = warnAt > 0 && rounded >= warnAt;
			contextWarnPct = triggeredDanger || triggeredWarn ? rounded : null;
		} else {
			contextPct = null;
			contextWarnPct = null;
		}
	};

	const render = (ctx: ExtensionContext) => {
		if (!busy) {
			setWorkingAndEmit(ctx, undefined);
			return;
		}
		const now = Date.now();
		const lang = activeLang();
		const theme = ctx.ui.theme;
		const liveAccentHex = accentHexOf(ctx);
		if (liveAccentHex !== accentHex) {
			accentHex = liveAccentHex;
			applyFrames(ctx);
		}
		if (continueUntil > 0 && now < continueUntil) return;
		if (continueUntil > 0) continueUntil = 0;

		const list = [...active.values()];
		const warnAt = config.contextWarnAt ?? 80;
		const dangerAt = config.contextDangerAt ?? 95;
		const effectiveDangerAt = warnAt > 0 && dangerAt > 0 ? Math.max(warnAt, dangerAt) : dangerAt;
		const isDanger = effectiveDangerAt > 0 && contextWarnPct != null && contextWarnPct >= effectiveDangerAt;
		const isWarn = !isDanger && warnAt > 0 && contextWarnPct != null && contextWarnPct >= warnAt;
		const ctxWarn = isDanger
			? theme.fg("error", lang === "en" ? `⚠ ctx ${contextWarnPct}% · ` : `⚠ 上下文${contextWarnPct}% · `)
			: isWarn
				? theme.fg("warning", lang === "en" ? `⚠ ctx ${contextWarnPct}% · ` : `⚠ 上下文${contextWarnPct}% · `)
				: "";

		const subtleCtxHud =
			!ctxWarn && featureOn("contextHud") && contextPct != null
				? theme.fg("dim", ` · ctx ${contextPct}%`)
				: "";

		const pendingCount = Math.max(queuedInputs, ctx.hasPendingMessages?.() ? 1 : 0);
		const queueBadge =
			featureOn("queue") && pendingCount > 0
				? theme.fg("dim", lang === "en" ? ` · +${pendingCount} queued` : ` · +${pendingCount} 排队`)
				: "";

		// Blocking UI prompt takes priority so users know PI is waiting on them
		if (uiPromptDepth > 0) {
			const waitLabel = theme.fg("warning", uiWaitingText());
			const curTool = list.length > 0 ? list[rotateIdx % list.length]! : undefined;
			const toolHint = curTool ? theme.fg("dim", ` · ${curTool.label}`) : "";
			setWorkingAndEmit(ctx, ctxWarn + waitLabel + toolHint + queueBadge + subtleCtxHud);
			return;
		}

		const tpsPrefix =
			config.showTokPerSec && currentTps > 0 && list.length === 0 && now - lastTextDeltaMs < 3_500
				? theme.fg("dim", `~${currentTps} tok/s · `)
				: "";

		const fx = (text: string) =>
			featureOn("shimmer") ? shimmer(text, tick, accentHex, ctx) : theme.fg("accent", text);
		const fxRare = (text: string) =>
			featureOn("shimmer") ? rainbowShimmer(text, tick, ctx) : theme.fg("accent", text);

		if (list.length === 0) {
			if (config.narrate && narratedStatus && now - narratedAtMs < NARRATE_MIN_MS) {
				setWorkingAndEmit(
					ctx,
					ctxWarn +
						tpsPrefix +
						fx(narratedStatus) +
						theme.fg("dim", DOT_FRAMES[Math.floor(tick / 3) % DOT_FRAMES.length]!) +
						queueBadge +
						subtleCtxHud,
				);
				return;
			}

			if (showingDone && now - showingDone.startedAt >= QUEUE_ITEM_MS) {
				lastSticky = { item: showingDone.item, endedAt: now };
				showingDone = null;
			}
			if (!showingDone && doneQueue.length > 0) {
				showingDone = { item: doneQueue.shift()!, startedAt: now };
			}
			if (showingDone) {
				const dur = theme.fg("dim", ` · ${fmtDuration(showingDone.item.durationMs)}`);
				const line = showingDone.item.isError
					? theme.fg("error", `✗ ${showingDone.item.label}`) + dur
					: theme.fg("success", "✓ ") + fx(showingDone.item.label) + dur;
				setWorkingAndEmit(ctx, ctxWarn + line + queueBadge + subtleCtxHud);
				return;
			}
			if (lastSticky && now - lastSticky.endedAt < LAST_STICKY_MS) {
				const dur = theme.fg("dim", ` · ${fmtDuration(lastSticky.item.durationMs)}`);
				const line = lastSticky.item.isError
					? theme.fg("error", `✗ ${lastSticky.item.label}`) + dur
					: theme.fg("success", "✓ ") + fx(lastSticky.item.label) + dur;
				setWorkingAndEmit(ctx, ctxWarn + line + queueBadge + subtleCtxHud);
				return;
			}

			if (!firstTokenSeen) {
				if (!waitingPhrase || waitingPhraseTick >= WAITING_PHRASE_TICKS) {
					waitingPhrase = featureOn("phrases")
						? pickDifferent(lang === "en" ? WAITING_PHRASES_EN : WAITING_PHRASES_ZH, waitingPhrase)
						: tr("等待模型响应", "Waiting for model");
					waitingPhraseTick = 0;
				}
				const dots = DOT_FRAMES[Math.floor(tick / 3) % DOT_FRAMES.length]!;
				setWorkingAndEmit(
					ctx,
					ctxWarn + tpsPrefix + fx(waitingPhrase) + theme.fg("dim", dots) + queueBadge + subtleCtxHud,
				);
				return;
			}

			if (config.narrate && narratedStatus) {
				if (now - lastActivityMs < NARRATE_GRACE_MS) {
					setWorkingAndEmit(
						ctx,
						ctxWarn +
							tpsPrefix +
							fx(narratedStatus) +
							theme.fg("dim", DOT_FRAMES[Math.floor(tick / 3) % DOT_FRAMES.length]!) +
							queueBadge +
							subtleCtxHud,
					);
					return;
				}
				if (now - narratedAtMs >= NARRATE_MIN_MS) {
					narratedStatus = null;
				}
			}

			// Streaming large tool-call arguments (e.g. write/edit) before tool_execution_start
			if (streamingToolCallName) {
				const prep = featureOn("phrases")
					? lang === "en"
						? `Preparing ${streamingToolCallName}`
						: `准备调用 ${streamingToolCallName}`
					: `${streamingToolCallName}`;
				const dots = DOT_FRAMES[Math.floor(tick / 3) % DOT_FRAMES.length]!;
				const total = activeTaskElapsedMs(now) > 0 ? fmtTime(activeTaskElapsedMs(now)) : "";
				const totalPart = total ? (lang === "en" ? ` · total ${total}` : ` · 总${total}`) : "";
				setWorkingAndEmit(
					ctx,
					ctxWarn + tpsPrefix + fx(prep) + theme.fg("dim", totalPart + dots) + queueBadge + subtleCtxHud,
				);
				return;
			}

			if (!thinkingPhrase || thinkingPhraseTick >= (isRarePhrase ? RARE_PHRASE_TICKS : THINKING_PHRASE_TICKS)) {
				const elapsed = activeTaskElapsedMs(now);
				let pool: readonly string[];
				const holiday = featureOn("holidays") && !holidayShown ? holidayPhrase(lang) : null;
				if (holiday) {
					holidayShown = true;
					pool = [holiday];
					isRarePhrase = true;
				} else if (featureOn("weekend") && !weekendShown && [0, 6].includes(new Date().getDay())) {
					pool = [pick(lang === "en" ? WEEKEND_PHRASES_EN : WEEKEND_PHRASES_ZH)];
					weekendShown = true;
					isRarePhrase = false;
				} else if (featureOn("rareEggs") && Math.random() < RARE_CHANCE && elapsed < THINKING_TIER_30S) {
					pool = lang === "en" ? RARE_PHRASES_EN : RARE_PHRASES_ZH;
					isRarePhrase = true;
				} else if (!featureOn("phrases")) {
					pool = [tr("思考中", "Thinking")];
					isRarePhrase = false;
				} else {
					isRarePhrase = false;
					const hour = new Date().getHours();
					const basePool = lang === "en" ? THINKING_PHRASES_EN : THINKING_PHRASES_ZH;
					const base = config.customPhrases?.length ? [...basePool, ...config.customPhrases] : basePool;
					const nightPool = lang === "en" ? NIGHT_PHRASES_EN : NIGHT_PHRASES_ZH;
					pool = featureOn("nightPhrases") && hour >= 0 && hour < 6 ? [...base, ...nightPool] : base;
					if (elapsed >= THINKING_TIER_30S) pool = [...pool, ...(lang === "en" ? THINKING_PHRASES_30S_EN : THINKING_PHRASES_30S_ZH)];
					if (elapsed >= THINKING_TIER_1M) pool = [...pool, ...(lang === "en" ? THINKING_PHRASES_1M_EN : THINKING_PHRASES_1M_ZH)];
					if (elapsed >= THINKING_TIER_5M) pool = [...pool, ...(lang === "en" ? THINKING_PHRASES_5M_EN : THINKING_PHRASES_5M_ZH)];
				}
				thinkingPhrase = pickDifferent(pool, thinkingPhrase);
				thinkingPhraseTick = 0;
			}
			const dots = DOT_FRAMES[Math.floor(tick / 3) % DOT_FRAMES.length]!;
			const totalMs = activeTaskElapsedMs(now);
			const totalStr = totalMs > 0 ? fmtTime(totalMs) : "";
			const totalPart = totalStr ? (lang === "en" ? ` · total ${totalStr}` : ` · 总${totalStr}`) : "";
			setWorkingAndEmit(
				ctx,
				ctxWarn +
					tpsPrefix +
					(isRarePhrase ? fxRare(thinkingPhrase) : fx(thinkingPhrase)) +
					theme.fg("dim", totalPart + dots) +
					queueBadge +
					subtleCtxHud,
			);
			return;
		}

		const cur = list[rotateIdx % list.length]!;
		const elapsed = Math.max(0, now - cur.startedAt - cur.pausedMs);
		const eta = toolEtaText(cur, lang, now);
		const secs =
			!eta && elapsed >= SHOW_ELAPSED_AFTER_MS
				? theme.fg("dim", ` ${fmtTime(elapsed)}`)
				: "";
		const more = list.length > 1
			? theme.fg("dim", lang === "en" ? ` · +${list.length - 1} more` : ` · 另 ${list.length - 1} 项`)
			: "";
		const progress = cur.progress ? theme.fg("dim", ` · ${cur.progress}`) : "";
		const git = cur.isGit && gitBranchCache?.branch ? theme.fg("dim", ` · ${gitBranchCache.branch}`) : "";
		const activeSubagentCount = list.filter((tool) => tool.isSubagent).length;
		const subHint =
			activeSubagentCount > 1
				? theme.fg("dim", featureOn("phrases")
					? (lang === "en" ? ` · minion×${activeSubagentCount}` : ` · 小弟×${activeSubagentCount}`)
					: ` · sub×${activeSubagentCount}`)
				: "";

		// Surface active nested calls (codemode / ctx.executeTool) under parent tool
		const childCalls = [...nestedActive.values()].filter((n) => n.parentId === cur.id);
		const nestedList = childCalls.length > 0 ? childCalls : [...nestedActive.values()];
		let nestedHint = "";
		if (nestedList.length > 0) {
			const latestNested = nestedList[nestedList.length - 1]!;
			const nProg = latestNested.progress ? ` (${latestNested.progress})` : "";
			const nMore = nestedList.length > 1 ? ` +${nestedList.length - 1}` : "";
			nestedHint = theme.fg("dim", ` · ↳ ${latestNested.label}${nProg}${nMore}`);
		}

		const combo =
			featureOn("combo") && streak >= COMBO_THRESHOLD
				? theme.fg("warning", lang === "en" ? `Combo ×${streak} · ` : `火力全开×${streak} · `)
				: "";
		const slow =
			elapsed >= SLOW_TOOL_MS
				? theme.fg(
					"warning",
					featureOn("phrases")
						? (lang === "en" ? "Taking a while · " : "这个有点慢 · ")
						: (lang === "en" ? "Slow · " : "较慢 · "),
				)
				: "";

		const narrFresh =
			config.narrate &&
			narratedStatus &&
			(now - narratedAtMs < NARRATE_MIN_MS || list.length > 0 || now - lastActivityMs < NARRATE_GRACE_MS);

		if (narrFresh) {
			setWorkingAndEmit(
				ctx,
				ctxWarn +
					combo +
					slow +
					fx(narratedStatus!) +
					theme.fg("dim", ` · ${cur.label}`) +
					nestedHint +
					git +
					progress +
					eta +
					secs +
					more +
					subHint +
					queueBadge +
					subtleCtxHud,
			);
			return;
		}

		const openingPrefix =
			featureOn("phrases") && toolOpeningText && firstToolStartedAt > 0 && now - firstToolStartedAt < TOOL_OPENING_MS
				? theme.fg("dim", `${toolOpeningText} · `)
				: "";

		setWorkingAndEmit(
			ctx,
			ctxWarn +
				combo +
				slow +
				openingPrefix +
				fx(cur.label) +
				nestedHint +
				git +
				progress +
				eta +
				secs +
				more +
				subHint +
				queueBadge +
				subtleCtxHud,
		);
	};

	const startTick = (ctx: ExtensionContext) => {
		if (tickTimer) return;
		lastClockMs = Date.now();
		tickTimer = unrefTimer(
			setInterval(() => {
				if (!busy) return;
				const now = Date.now();
				tick++;
				thinkingPhraseTick++;
				waitingPhraseTick++;
				flushClock(now);
				if (active.size > 1 && tick % Math.round(ROTATE_MS / TICK_MS) === 0) {
					rotateIdx++;
				}
				refreshContextUsage(ctx, now);
				if (lastTextDeltaMs > 0 && now - lastTextDeltaMs >= 3_500) {
					currentTps = 0;
					tokBucket = 0;
					tokBucketStartMs = 0;
				} else if (config.showTokPerSec && tokBucketStartMs > 0 && now - tokBucketStartMs >= 1500) {
					const elapsed = (now - tokBucketStartMs) / 1000;
					currentTps = elapsed > 0 ? Math.round(tokBucket / elapsed) : 0;
					tokBucket = 0;
					tokBucketStartMs = now;
				}
				const remindAt = config.workRemindAt ?? 3;
				const remindEveryMs = remindAt * 3_600_000;
				if (remindEveryMs > 0 && sessionActiveMs >= (workRemindCount + 1) * remindEveryMs) {
					workRemindCount++;
					ctx.ui.notify(
						tr(
							`☕ 累计活跃 ${fmtTime(sessionActiveMs)}，起来喝口水吧`,
							`☕ Active for ${fmtTime(sessionActiveMs)} — time for a quick break!`,
						),
						"info",
					);
				}
				render(ctx);
			}, TICK_MS),
		);
	};

	const stopTick = () => {
		if (tickTimer) {
			clearInterval(tickTimer);
			tickTimer = null;
		}
	};

	const resetRequestState = (ctx: ExtensionContext, now: number = Date.now()) => {
		const startingNewTask = !taskActive || agentStartMs === 0;
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		busy = false;
		tick = 0;
		rotateIdx = 0;
		toolCount = 0;
		firstTokenSeen = false;
		outputTokens = 0;
		turnCost = 0;
		turnInputTokens = 0;
		turnOutputTokens = 0;
		turnCacheRead = 0;
		turnCacheWrite = 0;
		turnReasoningTokens = 0;
		thinkingMs = 0;
		toolMs = 0;
		lastClockMs = now;
		streak = 0;
		maxStreak = 0;
		subagentTotal = 0;
		lastToolEndMs = 0;
		narratedStatus = null;
		narratedAtMs = 0;
		lastActivityMs = 0;
		recentText = "";
		streamingToolCallName = null;
		resolvedPreset = null;
		agentStartMs = now;
		firstToolStartedAt = 0;
		toolOpeningText = null;
		uiPromptPausedTotalMs = 0;
		if (startingNewTask) {
			taskActive = true;
			taskStartedAt = now;
			taskPausedMs = 0;
			taskToolCount = 0;
			taskThinkingMs = 0;
			taskToolMs = 0;
			queuedInputs = 0;
		} else if (queuedInputs > 0) {
			queuedInputs = Math.max(0, queuedInputs - 1);
		}
		tokBucket = 0;
		tokBucketStartMs = 0;
		lastTextDeltaMs = 0;
		currentTps = 0;
		holidayShown = false;
		thinkingPhrase = null;
		thinkingPhraseTick = THINKING_PHRASE_TICKS;
		isRarePhrase = false;
		waitingPhrase = null;
		waitingPhraseTick = 0;
		continueUntil = 0;
		pendingStopReason = undefined;
		if (doneTimer) {
			clearTimeout(doneTimer);
			doneTimer = null;
		}
		ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
		accentHex = accentHexOf(ctx);
	};

	// ─── Optional PI 1.8 Markdown Transformer (dim/hide ⏵ lines in chat) ──

	if (typeof pi.registerMarkdownTransformer === "function") {
		pi.registerMarkdownTransformer(
			(markdown, context) => {
				if (context.messageType !== "assistant") return markdown;
				return transformNarrationMarkdown(markdown, config.narrationDisplay ?? "show");
			},
			{ messageTypes: ["assistant"] },
		);
	}

	// ─── 生命周期事件 ──────────────────────────────────────────────

	pi.on("session_start", async (_e, ctx) => {
		ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
		ctx.ui.setStatus(MODEL_STATUS_KEY, undefined);
		if (config.debugLog) {
			try {
				const p = debugLogPath();
				const st = fs.statSync(p);
				if (st.size > DEBUG_LOG_MAX_BYTES) fs.writeFileSync(p, "", "utf8");
			} catch {}
		}
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		busy = false;
		tick = 0;
		rotateIdx = 0;
		toolCount = 0;
		firstTokenSeen = false;
		outputTokens = 0;
		turnCost = 0;
		turnInputTokens = 0;
		turnOutputTokens = 0;
		turnCacheRead = 0;
		turnCacheWrite = 0;
		turnReasoningTokens = 0;
		sessionCost = 0;
		sessionInputTokens = 0;
		sessionOutputTokens = 0;
		sessionCacheRead = 0;
		sessionCacheWrite = 0;
		sessionReasoningTokens = 0;
		seenMessageTs.clear();
		seenToolResultIds.clear();
		seenCompactionIds.clear();
		seenUsageEntryIds.clear();
		unkeyedLiveUsage.clear();
		seenLiveObjects = new WeakSet<object>();
		thinkingMs = 0;
		toolMs = 0;
		lastClockMs = 0;
		streak = 0;
		lastToolEndMs = 0;
		narratedStatus = null;
		narratedAtMs = 0;
		lastActivityMs = 0;
		recentText = "";
		streamingToolCallName = null;
		wasAborted = false;
		weekendShown = false;
		agentStartMs = 0;
		firstToolStartedAt = 0;
		toolOpeningText = null;
		taskActive = false;
		taskStartedAt = 0;
		taskPausedMs = 0;
		taskToolCount = 0;
		taskThinkingMs = 0;
		taskToolMs = 0;
		queuedInputs = 0;
		uiPromptDepth = 0;
		uiPromptKind = null;
		uiPromptPausedAt = 0;
		uiPromptPausedTotalMs = 0;
		thinkingPhrase = null;
		thinkingPhraseTick = 0;
		isRarePhrase = false;
		waitingPhrase = null;
		waitingPhraseTick = 0;
		continueUntil = 0;
		contextPct = null;
		contextWarnPct = null;
		lastContextCheckMs = 0;
		resolvedPreset = null;
		lastEmittedWorking = UNSET_WORKING;
		lastAppliedFramesKey = "";
		sessionStartMs = Date.now();
		currentModelId = "";
		tokBucket = 0;
		tokBucketStartMs = 0;
		lastTextDeltaMs = 0;
		currentTps = 0;
		holidayShown = false;
		sessionActiveMs = 0;
		workRemindCount = 0;
		subagentTotal = 0;
		maxStreak = 0;
		pendingStopReason = undefined;
		if (doneTimer) {
			clearTimeout(doneTimer);
			doneTimer = null;
		}
		if (modelTimer) {
			clearTimeout(modelTimer);
			modelTimer = null;
		}
		stopTick();
		{
			const loaded = readConfig(activeLang());
			config = loaded.cfg;
			rawConfig = loaded.raw;
			configReadError = loaded.error ?? null;
		}
		if (!fs.existsSync(configPath())) {
			try {
				writeConfig(config, rawConfig);
			} catch (error) {
				ctx.ui.notify(tr(`配置初始化失败：${errorText(error)}`, `Failed to initialize config: ${errorText(error)}`), "error");
			}
		} else if (configReadError) {
			ctx.ui.notify(
				tr(`活动配置读取失败，已临时使用默认值：${configReadError}`, `Failed to read activity config; using defaults: ${configReadError}`),
				"warning",
			);
		}
		reconcileSessionUsage(ctx, false);
		accentHex = accentHexOf(ctx);
		applyFrames(ctx, true);
		setWorkingAndEmit(ctx, undefined);
		ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
	});

	pi.on("input", async (event, ctx) => {
		if (event.streamingBehavior === "steer" || event.streamingBehavior === "followUp") {
			if (!busy && !taskActive) return;
			queuedInputs++;
			if (!taskActive && agentStartMs > 0) {
				taskActive = true;
				taskStartedAt = agentStartMs;
			}
			if (busy) render(ctx);
		}
	});

	pi.on("before_agent_start", async (event, ctx) => {
		dbg("before_agent_start", { messageType: (event as { messageType?: string }).messageType ?? "user" });
		resetRequestState(ctx);
		const sections = event.systemPromptOptions?.sections;
		if (!config.narrate) {
			if (sections && typeof sections === "object" && "working_activity" in sections) {
				delete sections.working_activity;
			}
			return;
		}
		const instruction = narrateInstruction(activeLang());
		// PI 1.8+: 写入结构化 systemPromptOptions.sections，保持 provider prompt cache 命中
		if (sections && typeof sections === "object") {
			sections.working_activity = instruction;
			return;
		}
		// 兼容旧版 PI（无 systemPromptOptions.sections）
		return { systemPrompt: `${event.systemPrompt}\n\n${instruction}` };
	});

	pi.on("agent_start", async (_e, ctx) => {
		const now = Date.now();
		dbg("agent_start", { narrate: config.narrate });
		if (!taskActive || agentStartMs === 0) {
			resetRequestState(ctx, now);
		}
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		busy = true;
		lastClockMs = now;
		firstTokenSeen = false;
		narratedStatus = null;
		narratedAtMs = 0;
		lastActivityMs = 0;
		recentText = "";
		streamingToolCallName = null;
		tokBucket = 0;
		tokBucketStartMs = 0;
		lastTextDeltaMs = 0;
		currentTps = 0;
		ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
		thinkingPhraseTick = THINKING_PHRASE_TICKS;
		thinkingPhrase = null;
		isRarePhrase = false;
		waitingPhrase = null;
		waitingPhraseTick = 0;
		rotateIdx = 0;
		if (wasAborted) {
			wasAborted = false;
			if (featureOn("continuePhrases")) {
				const lang = activeLang();
				setWorkingAndEmit(ctx, ctx.ui.theme.fg("accent", pick(lang === "en" ? CONTINUE_PHRASES_EN : CONTINUE_PHRASES_ZH)));
				continueUntil = now + 1500;
			}
		}
		if (!accentHex) accentHex = accentHexOf(ctx);
		applyFrames(ctx);
		refreshContextUsage(ctx, now, true);
		if (continueUntil === 0) render(ctx);
		startTick(ctx);
	});

	pi.on("turn_start", async (_event, ctx) => {
		firstTokenSeen = false;
		waitingPhrase = null;
		waitingPhraseTick = WAITING_PHRASE_TICKS;
		narratedStatus = null;
		recentText = "";
		streamingToolCallName = null;
		firstToolStartedAt = 0;
		toolOpeningText = null;
		currentTps = 0;
		tokBucket = 0;
		tokBucketStartMs = 0;
		lastTextDeltaMs = 0;
		if (queuedInputs > 0 && ctx.hasPendingMessages && !ctx.hasPendingMessages()) {
			queuedInputs = 0;
		}
	});

	pi.on("message_start", async (event, _ctx) => {
		if (event.message?.role === "assistant") {
			recentText = "";
			streamingToolCallName = null;
		}
	});

	pi.on("ui_prompt_start", async (event, ctx) => {
		const now = Date.now();
		flushClock(now);
		uiPromptDepth++;
		uiPromptKind = event.kind;
		if (uiPromptDepth === 1) {
			uiPromptPausedAt = now;
		}
		dbg("ui_prompt_start", { kind: event.kind, depth: uiPromptDepth });
		if (busy) render(ctx);
	});

	pi.on("ui_prompt_end", async (event, ctx) => {
		const now = Date.now();
		uiPromptDepth = Math.max(0, uiPromptDepth - 1);
		if (uiPromptDepth === 0) {
			const pausedDelta = uiPromptPausedAt > 0 ? Math.max(0, now - uiPromptPausedAt) : 0;
			uiPromptPausedTotalMs += pausedDelta;
			if (taskActive) taskPausedMs += pausedDelta;
			for (const tool of active.values()) {
				tool.pausedMs += pausedDelta;
			}
			uiPromptKind = null;
			uiPromptPausedAt = 0;
			lastClockMs = now;
		}
		dbg("ui_prompt_end", { kind: event.kind, depth: uiPromptDepth });
		if (busy) render(ctx);
	});

	pi.on("tool_execution_start", async (event, ctx) => {
		const nowMs = Date.now();
		flushClock(nowMs);
		busy = true;
		lastActivityMs = nowMs;
		streamingToolCallName = null;
		const lang = activeLang();
		const id = String(event.toolCallId ?? event.toolName ?? Math.random());
		const name = String(event.toolName ?? "tool");
		const label = featureOn("phrases")
			? summarize(name, event.args, lang, config.customActions)
			: plainLabel(name, event.args);

		// 嵌套工具调用（如 codemode 内部 ctx.executeTool）：独立追踪展示，不污染顶层工具计数/连击
		if (event.parentToolCallId) {
			dbg("nested_tool_start", { name, parentId: event.parentToolCallId });
			nestedActive.set(id, {
				id,
				parentId: event.parentToolCallId,
				name,
				label,
				progress: null,
				percent: null,
				startedAt: nowMs,
			});
			render(ctx);
			startTick(ctx);
			return;
		}

		toolCount++;
		if (taskActive) taskToolCount++;
		dbg("tool_start", { name });
		if (active.size === 0 && firstToolStartedAt === 0) {
			firstToolStartedAt = nowMs;
			toolOpeningText = pick(lang === "en" ? TOOL_OPENING_PHRASES_EN : TOOL_OPENING_PHRASES_ZH);
		}
		if (active.size > 0 || (lastToolEndMs > 0 && nowMs - lastToolEndMs < 2500)) streak++;
		else streak = 1;
		maxStreak = Math.max(maxStreak, streak);

		const isSubagent = isSubagentTool(name);
		if (isSubagent) subagentTotal++;

		const isGit = isGitTool(name, event.args);
		if (isGit) {
			const argsRec = (event.args ?? {}) as Record<string, unknown>;
			const toolCwd =
				typeof argsRec.cwd === "string" && argsRec.cwd.trim()
					? argsRec.cwd
					: ctx.cwd;
			refreshGitBranch(toolCwd);
		}
		active.set(id, {
			id,
			name,
			label,
			progress: null,
			percent: null,
			isGit,
			startedAt: nowMs,
			pausedMs: 0,
			isSubagent,
		});
		// 不再每次工具启动都重置指示器帧动画（只在主题/预设实际变更时应用）
		render(ctx);
		startTick(ctx);
	});

	pi.on("tool_execution_update", async (event, ctx) => {
		const id = String(event.toolCallId ?? "");
		if (!id) return;
		const nested = nestedActive.get(id);
		if (nested) {
			const progress = extractToolProgress(event.partialResult);
			const percent = extractToolPercent(event.partialResult);
			let changed = false;
			if (progress && progress !== nested.progress) {
				nested.progress = progress;
				changed = true;
			}
			if (percent != null && percent !== nested.percent) {
				nested.percent = percent;
				changed = true;
			}
			if (!changed) return;
			lastActivityMs = Date.now();
			render(ctx);
			return;
		}
		const tool = active.get(id);
		if (!tool) return;
		const progress = extractToolProgress(event.partialResult);
		const percent = extractToolPercent(event.partialResult);
		let changed = false;
		if (progress && progress !== tool.progress) {
			tool.progress = progress;
			changed = true;
		}
		if (percent != null && percent !== tool.percent) {
			tool.percent = percent;
			changed = true;
		}
		if (!changed) return;
		lastActivityMs = Date.now();
		dbg("tool_progress", { name: tool.name, progress, percent });
		render(ctx);
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		const now = Date.now();
		flushClock(now);
		const id = String(event.toolCallId ?? "");

		if (event.parentToolCallId || (id && nestedActive.has(id))) {
			if (id) nestedActive.delete(id);
			render(ctx);
			return;
		}

		let finished: ActiveTool | undefined;
		if (id && active.has(id)) {
			finished = active.get(id);
			active.delete(id);
		} else if (event.toolName) {
			for (const [k, v] of active) {
				if (v.name === event.toolName) {
					finished = v;
					active.delete(k);
					break;
				}
			}
		}
		if (finished) {
			// 清理该父工具下可能残留的嵌套记录
			for (const [nid, n] of nestedActive) {
				if (n.parentId === finished.id) nestedActive.delete(nid);
			}
			lastToolEndMs = now;
			const isError = event.isError === true;
			const durationMs =
				typeof event.durationMs === "number" && Number.isFinite(event.durationMs) && event.durationMs >= 0
					? event.durationMs
					: Math.max(0, now - finished.startedAt - finished.pausedMs);
			const fast = durationMs < FAST_TOOL_MS;
			const lang = activeLang();
			dbg("tool_end", { name: finished.name, durationMs, fast, isError });

			const failPrefix = isError && featureOn("failPhrases")
				? `${pick(lang === "en" ? FAIL_PHRASES_EN : FAIL_PHRASES_ZH)} · `
				: "";
			const item: DoneItem = {
				label: `${failPrefix}${finished.label}`,
				isError,
				durationMs,
			};
			if (fast || isError) {
				if (isError) {
					showingDone = null;
					lastSticky = null;
					doneQueue.unshift(item);
				} else {
					doneQueue.push(item);
				}
				if (doneQueue.length > QUEUE_MAX) {
					const oldestSuccess = doneQueue.findIndex((queued) => !queued.isError);
					doneQueue.splice(oldestSuccess >= 0 ? oldestSuccess : doneQueue.length - 1, 1);
				}
			} else if (active.size === 0 && doneQueue.length === 0 && !showingDone) {
				// 较长工具结束后也粘留展示 ✓ label · duration 一小会儿
				lastSticky = { item, endedAt: now };
			}
		}
		if (active.size === 0) rotateIdx = 0;
		render(ctx);
	});

	pi.on("tool_result", async (event, _ctx) => {
		const usage = event.usage;
		if (!usage) return;
		if (event.toolCallId) {
			if (seenToolResultIds.has(event.toolCallId)) return;
			seenToolResultIds.add(event.toolCallId);
		} else {
			if (seenLiveObjects.has(event as object)) return;
			seenLiveObjects.add(event as object);
			recordUnkeyedLiveUsage("toolResult", usageSignature(usage as UsageLike));
		}
		addUsageTotals(usage as UsageLike, true);
	});

	pi.on("message_update", async (event, ctx) => {
		if (event.message?.role !== "assistant") return;
		const evt = event.assistantMessageEvent;
		if (!evt) return;
		if (evt.type !== "text_delta" && evt.type !== "thinking_delta" && evt.type !== "toolcall_delta") {
			dbg("msg_update", { type: evt.type });
		}
		if (evt.type === "text_delta") {
			const delta = typeof evt.delta === "string" ? evt.delta : "";
			const wasWaiting = !firstTokenSeen;
			firstTokenSeen = true;
			lastActivityMs = Date.now();
			if (delta && config.showTokPerSec) {
				if (!tokBucketStartMs) tokBucketStartMs = lastActivityMs;
				tokBucket += estimateTokens(delta);
				lastTextDeltaMs = lastActivityMs;
			}
			if (config.narrate && delta) {
				recentText = trimStreamBuffer(recentText + delta, 2000);
				const extracted = extractNarrationState(recentText);
				if (extracted.hasMarker && extracted.status && extracted.status !== narratedStatus) {
					narratedStatus = extracted.status;
					narratedAtMs = Date.now();
					dbg("narrate", { status: extracted.status });
					if (busy) render(ctx);
					return;
				}
			}
			if (wasWaiting && busy) render(ctx);
		} else if (evt.type === "thinking_delta") {
			const wasWaiting = !firstTokenSeen;
			firstTokenSeen = true;
			lastActivityMs = Date.now();
			if (wasWaiting && busy) render(ctx);
		} else if (evt.type === "toolcall_start" || evt.type === "toolcall_delta") {
			const wasWaiting = !firstTokenSeen;
			firstTokenSeen = true;
			lastActivityMs = Date.now();
			const partialContent = evt.partial?.content;
			if (Array.isArray(partialContent) && typeof evt.contentIndex === "number") {
				const block = partialContent[evt.contentIndex] as { type?: string; name?: string } | undefined;
				if (block?.type === "toolCall" && typeof block.name === "string" && block.name.trim()) {
					streamingToolCallName = block.name.trim();
				}
			}
			if ((wasWaiting || evt.type === "toolcall_start") && busy) render(ctx);
		} else if (evt.type === "toolcall_end") {
			streamingToolCallName = null;
		}
	});

	pi.on("message_end", async (event, _ctx) => {
		if (event.message?.role !== "assistant") return;
		const msg = event.message as { timestamp?: number; usage?: UsageLike };
		const usage = msg.usage;
		dbg("msg_end", { hasUsage: !!usage });
		if (!usage) return;
		if (typeof msg.timestamp === "number") {
			if (seenMessageTs.has(msg.timestamp)) return;
			seenMessageTs.add(msg.timestamp);
		} else {
			if (seenLiveObjects.has(msg)) return;
			seenLiveObjects.add(msg);
			recordUnkeyedLiveUsage("assistant", usageSignature(usage));
		}
		// outputTokens 在 timestamp 去重之后累加，防止重复计数
		addUsageTotals(usage, true);
	});

	const showBriefQuip = (ctx: ExtensionContext, quip: string) => {
		if (busy) {
			setWorkingAndEmit(ctx, ctx.ui.theme.fg("accent", quip));
			continueUntil = Date.now() + 2500;
			return;
		}
		if (modelTimer) clearTimeout(modelTimer);
		ctx.ui.setStatus(MODEL_STATUS_KEY, ctx.ui.theme.fg("accent", quip));
		modelTimer = unrefTimer(
			setTimeout(() => {
				modelTimer = null;
				ctx.ui.setStatus(MODEL_STATUS_KEY, undefined);
			}, 2500),
		);
	};

	pi.on("model_select", async (event, ctx) => {
		currentModelId = `${event.model.provider}/${event.model.id}`;
		// 会话恢复时不弹切换梗
		if (event.source === "restore") return;
		if (!featureOn("modelQuips")) return;
		const lang = activeLang();
		const quip = modelQuip(currentModelId, lang) ?? (lang === "en" ? `Model: ${event.model.id}` : `换模型了 · ${event.model.id}`);
		showBriefQuip(ctx, quip);
	});

	pi.on("thinking_level_select", async (event, ctx) => {
		if (event.level === event.previousLevel) return;
		if ((event as { source?: string }).source === "restore") return;
		if (!featureOn("modelQuips")) return;
		showBriefQuip(ctx, thinkingLevelQuip(event.level, activeLang(), featureOn("phrases")));
	});

	const flashStatus = (ctx: ExtensionContext, text: string, ms: number) => {
		if (doneTimer) clearTimeout(doneTimer);
		doneTimer = unrefTimer(
			setTimeout(() => {
				dbg("flash_show", { ms });
				ctx.ui.setStatus(DONE_STATUS_KEY, text);
				doneTimer = unrefTimer(
					setTimeout(() => {
						doneTimer = null;
						dbg("flash_clear");
						ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
					}, ms),
				);
			}, 60),
		);
	};

	pi.on("agent_end", async (event, ctx) => {
		flushClock(Date.now());
		busy = false;
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		streamingToolCallName = null;
		stopTick();
		// 清空工作行与事件总线，避免重试退避或结束后残留最后一句
		setWorkingAndEmit(ctx, undefined);
		const lastAssistant = [...(event.messages ?? [])]
			.reverse()
			.find((message) => message.role === "assistant");
		pendingStopReason = lastAssistant?.role === "assistant" ? lastAssistant.stopReason : undefined;
		dbg("agent_end", { stopReason: pendingStopReason, toolCount });
	});

	pi.on("agent_settled", async (event, ctx) => {
		const now = Date.now();
		flushClock(now);
		busy = false;
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		streamingToolCallName = null;
		stopTick();
		setWorkingAndEmit(ctx, undefined);
		reconcileSessionUsage(ctx, true);

		const stopReason = pendingStopReason;
		pendingStopReason = undefined;
		const aborted = event?.aborted === true || stopReason === "aborted";
		const lang = activeLang();
		const totalElapsedMs = activeTaskElapsedMs(now);
		const secs = Math.round(totalElapsedMs / 1000);
		const finalToolCount = taskActive && taskToolCount > toolCount ? taskToolCount : toolCount;
		const finalThinkingMs = taskActive && taskThinkingMs > thinkingMs ? taskThinkingMs : thinkingMs;
		const finalToolMs = taskActive && taskToolMs > toolMs ? taskToolMs : toolMs;
		const thinkSec = Math.round(finalThinkingMs / 1000);
		const toolSec = Math.round(finalToolMs / 1000);

		const hasMorePending = ctx.hasPendingMessages?.() === true;
		if (aborted || !hasMorePending) {
			taskActive = false;
			agentStartMs = 0;
			taskStartedAt = 0;
			taskPausedMs = 0;
			taskToolCount = 0;
			taskThinkingMs = 0;
			taskToolMs = 0;
			queuedInputs = 0;
		}

		if (aborted) {
			wasAborted = true;
			flashStatus(ctx, ctx.ui.theme.fg("dim", lang === "en" ? "Stopped" : "好，停了"), 1200);
			return;
		}
		if (stopReason === "error") {
			flashStatus(ctx, ctx.ui.theme.fg("error", lang === "en" ? "Oops, error" : "哎呀，出错了"), 2000);
			return;
		}
		if (stopReason === "length") {
			flashStatus(ctx, ctx.ui.theme.fg("warning", lang === "en" ? "Output limit reached" : "到输出上限了"), 2000);
			return;
		}

		const tokPart = outputTokens > 0 ? ` · ${fmtTokens(outputTokens)} tok` : "";
		const toolPart = finalToolCount > 0
			? (lang === "en" ? ` · ${finalToolCount} tool${finalToolCount === 1 ? "" : "s"}` : ` · ${finalToolCount} 工具`)
			: "";
		const timePart = secs >= 3
			? (lang === "en" ? ` · thought ${thinkSec}s worked ${toolSec}s` : ` · 想 ${thinkSec}s 干 ${toolSec}s`)
			: "";
		const comboPart = featureOn("combo") && finalToolCount >= 10
			? (lang === "en" ? " · 10× Combo" : " · 十连击")
			: "";

		const donePhrase = featureOn("phrases")
			? pick(lang === "en" ? DONE_PHRASES_EN : DONE_PHRASES_ZH)
			: (lang === "en" ? "Done" : "完成");
		flashStatus(
			ctx,
			ctx.ui.theme.fg("success", `${donePhrase} ✓`) +
				ctx.ui.theme.fg("dim", `${toolPart}${timePart}${tokPart}${comboPart}`),
			3000,
		);
		if (secs >= 3) {
			const costOn = featureOn("cost");
			const turnTotalTok = turnInputTokens + turnOutputTokens + turnCacheRead + turnCacheWrite;
			const costPart = costOn && turnCost > 0 ? ` · 💰 ${fmtCost(turnCost)}` : "";
			const tokSummary = costOn && turnTotalTok > 0 ? ` · 🔥 ${fmtTokens(turnTotalTok)} tok` : "";
			ctx.ui.notify(
				lang === "en"
					? `⏱ Total ${fmtTime(totalElapsedMs)}${toolPart} · thought ${thinkSec}s worked ${toolSec}s${costPart}${tokSummary}`
					: `⏱ 总用时 ${fmtTime(totalElapsedMs)}${toolPart} · 想${thinkSec}s 干${toolSec}s${costPart}${tokSummary}`,
				"info",
			);
		}
	});

	pi.on("session_compact", async (event, ctx) => {
		dbg("compact", { reason: event.reason, willRetry: event.willRetry });
		contextWarnPct = null;
		contextPct = null;
		lastContextCheckMs = 0;

		const lang = activeLang();
		const lively = featureOn("phrases");
		const entry = event.compactionEntry as { id?: string; tokensBefore?: number; usage?: UsageLike } | undefined;
		const tokensBefore = entry?.tokensBefore;
		const usage = entry?.usage;
		const after = ctx.getContextUsage();
		const tokensAfter = after?.tokens;

		const parts: string[] = [];
		if (event.reason === "overflow") {
			parts.push(
				lively
					? pick(lang === "en" ? OVERFLOW_PHRASES_EN : OVERFLOW_PHRASES_ZH)
					: tr("溢出压缩", "Overflow compaction"),
			);
		} else {
			parts.push(
				lively
					? pick(lang === "en" ? COMPACT_PHRASES_EN : COMPACT_PHRASES_ZH)
					: tr("上下文已压缩", "Context compacted"),
			);
		}

		if (typeof tokensBefore === "number" && tokensBefore > 0) {
			if (typeof tokensAfter === "number") {
				const saved = Math.round((1 - tokensAfter / tokensBefore) * 100);
				parts.push(`${fmtTokens(tokensBefore)}→${fmtTokens(tokensAfter)} tok`);
				if (saved > 0) {
					parts.push(lively
						? (lang === "en" ? `saved ${saved}%` : `省了 ${saved}%`)
						: `-${saved}%`);
				}
			} else {
				// 压缩后立即 getContextUsage().tokens 常为 null，仍保留压缩前 token 信息
				parts.push(lang === "en" ? `was ${fmtTokens(tokensBefore)} tok` : `压缩前 ${fmtTokens(tokensBefore)} tok`);
			}
		}
		if (event.willRetry) {
			parts.push(
				lively
					? pick(lang === "en" ? COMPACT_RETRY_PHRASES_EN : COMPACT_RETRY_PHRASES_ZH)
					: tr("将重试", "retrying"),
			);
		}

		if (usage) {
			const cid = typeof entry?.id === "string" ? entry.id : "";
			if (cid) {
				if (!seenCompactionIds.has(cid)) {
					seenCompactionIds.add(cid);
					addUsageTotals(usage, true);
				}
			} else if (!entry || !seenLiveObjects.has(entry)) {
				if (entry) seenLiveObjects.add(entry);
				recordUnkeyedLiveUsage("compaction", usageSignature(usage));
				addUsageTotals(usage, true);
			}
		}

		flashStatus(ctx, ctx.ui.theme.fg("accent", parts.join(" · ")), 3000);
	});

	pi.on("session_compact_failed", async (event, ctx) => {
		dbg("compact_failed", { reason: event.reason, aborted: event.aborted, errorMessage: event.errorMessage });
		const lang = activeLang();
		const lively = featureOn("phrases");
		const parts: string[] = [];
		if (event.aborted) {
			parts.push(
				lively
					? (lang === "en" ? "Compaction cancelled" : "压缩取消了")
					: (lang === "en" ? "Compaction aborted" : "上下文压缩已取消"),
			);
		} else {
			parts.push(
				lively
					? (lang === "en" ? "Compaction failed" : "压缩翻车了")
					: (lang === "en" ? "Compaction failed" : "上下文压缩失败"),
			);
		}
		if (!event.aborted && event.errorMessage) {
			const brief = short(event.errorMessage, 36);
			if (brief) parts.push(brief);
		}
		flashStatus(
			ctx,
			ctx.ui.theme.fg(event.aborted ? "warning" : "error", parts.join(" · ")),
			3000,
		);
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		busy = false;
		active.clear();
		nestedActive.clear();
		doneQueue.length = 0;
		showingDone = null;
		lastSticky = null;
		streamingToolCallName = null;
		uiPromptDepth = 0;
		uiPromptKind = null;
		uiPromptPausedAt = 0;
		taskActive = false;
		agentStartMs = 0;
		taskStartedAt = 0;
		taskPausedMs = 0;
		taskToolCount = 0;
		taskThinkingMs = 0;
		taskToolMs = 0;
		queuedInputs = 0;
		stopTick();
		waitingPhrase = null;
		waitingPhraseTick = 0;
		if (doneTimer) {
			clearTimeout(doneTimer);
			doneTimer = null;
		}
		if (modelTimer) {
			clearTimeout(modelTimer);
			modelTimer = null;
		}
		lastEmittedWorking = UNSET_WORKING;
		lastAppliedFramesKey = "";
		setWorkingAndEmit(ctx, undefined);
		ctx.ui.setWorkingIndicator();
		ctx.ui.setStatus(DONE_STATUS_KEY, undefined);
		ctx.ui.setStatus(MODEL_STATUS_KEY, undefined);
	});

	// ─── 设置面板与 Doctor ─────────────────────────────────────────

	const settingValue = (id: string): string => {
		switch (id) {
			case "mode": return config.mode ?? "lively";
			case "lang": return config.lang ?? "auto";
			case "frames": return config.frames;
			case "narrate": return config.narrate ? "on" : "off";
			case "narrationDisplay": return config.narrationDisplay ?? "show";
			case "tps": return config.showTokPerSec ? "on" : "off";
			case "warn": return (config.contextWarnAt ?? 80) === 0 ? "off" : `${config.contextWarnAt ?? 80}%`;
			case "danger": return (config.contextDangerAt ?? 95) === 0 ? "off" : `${config.contextDangerAt ?? 95}%`;
			case "remind": return (config.workRemindAt ?? 3) === 0 ? "off" : `${config.workRemindAt ?? 3}h`;
			default: {
				if (!id.startsWith("feature:")) return "";
				const name = id.slice("feature:".length);
				const explicit = config.features?.[name];
				return typeof explicit === "boolean" ? (explicit ? "on" : "off") : "auto";
			}
		}
	};

	const configWithSetting = (id: string, value: string): Config => {
		switch (id) {
			case "mode": return { ...config, mode: value as "lively" | "minimal" };
			case "lang": return { ...config, lang: value as LangSetting };
			case "frames": return { ...config, frames: value };
			case "narrate": return { ...config, narrate: value === "on" };
			case "narrationDisplay": return { ...config, narrationDisplay: value as NarrationDisplay };
			case "tps": return { ...config, showTokPerSec: value === "on" };
			case "warn": return { ...config, contextWarnAt: value === "off" ? 0 : Number(value.replace("%", "")) };
			case "danger": return { ...config, contextDangerAt: value === "off" ? 0 : Number(value.replace("%", "")) };
			case "remind": return { ...config, workRemindAt: value === "off" ? 0 : Number(value.replace("h", "")) };
			default: {
				if (!id.startsWith("feature:")) return config;
				const name = id.slice("feature:".length);
				const features = { ...config.features };
				if (value === "auto") delete features[name];
				else features[name] = value === "on";
				return { ...config, features };
			}
		}
	};

	const refreshAfterConfigChange = (ctx: ExtensionContext) => {
		resolvedPreset = null;
		applyFrames(ctx, true);
		if (!config.showTokPerSec) {
			currentTps = 0;
			tokBucket = 0;
			tokBucketStartMs = 0;
		}
		if (!config.narrate) {
			narratedStatus = null;
			recentText = "";
		}
		thinkingPhrase = null;
		thinkingPhraseTick = THINKING_PHRASE_TICKS;
		isRarePhrase = false;
		waitingPhrase = null;
		lastContextCheckMs = 0;
		refreshContextUsage(ctx, Date.now(), true);
		if (busy) render(ctx);
	};

	const openSettings = async (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") {
			ctx.ui.notify(tr("/activity settings 需要 TUI 模式", "/activity settings requires TUI mode"), "error");
			return;
		}
		const lang = activeLang();
		const labels = lang === "en" ? FEATURE_LABELS_EN : FEATURE_LABELS_ZH;
		const items: SettingItem[] = [
			{ id: "mode", label: tr("模式", "Mode"), description: tr("lively 显示全部效果；minimal 只保留工具、计时和预警。", "lively shows full copy & fx; minimal keeps tools, timers & warnings."), currentValue: settingValue("mode"), values: ["lively", "minimal"] },
			{ id: "lang", label: tr("语言", "Language"), description: tr("auto 自动按系统语言选择；也可强制 zh 或 en。", "auto detects system locale; override with zh or en."), currentValue: settingValue("lang"), values: ["auto", "zh", "en"] },
			{ id: "frames", label: tr("动画预设", "Frames"), description: tr("按 Enter/Space 切换，顶部会立即播放当前预设。", "Press Enter/Space to cycle; live preview updates above."), currentValue: settingValue("frames"), values: ["random", ...Object.keys(FRAME_PRESETS)] },
			{ id: "narrate", label: tr("模型自述", "Self-narration"), description: tr("让模型在每个步骤输出一行不超过 20 字的状态。", "Ask model to emit a short ⏵ status line at each step."), currentValue: settingValue("narrate"), values: ["on", "off"] },
			{ id: "narrationDisplay", label: tr("聊天自述显示", "Chat ⏵ display"), description: tr("show 原样显示；dim 弱化引用；hide 隐藏聊天中的 ⏵ 行（需 PI 1.8+）。", "show raw ⏵ lines, dim as quote, or hide from assistant chat (PI 1.8+)."), currentValue: settingValue("narrationDisplay"), values: ["show", "dim", "hide"] },
			{ id: "tps", label: tr("流式速率", "Streaming tok/s"), description: tr("显示基于文本增量估算的 ~tok/s。", "Show estimated ~tok/s from streaming text deltas."), currentValue: settingValue("tps"), values: ["on", "off"] },
			{ id: "warn", label: tr("上下文预警", "Context warn"), description: tr("达到阈值后显示黄色提示；off 关闭（不影响危险阈值）。", "Yellow warning threshold; off disables warn only."), currentValue: settingValue("warn"), values: ["off", "70%", "80%", "85%", "90%", "95%"] },
			{ id: "danger", label: tr("上下文危险", "Context danger"), description: tr("达到阈值后提示变红；off 关闭。", "Red danger threshold; off disables danger alert."), currentValue: settingValue("danger"), values: ["off", "90%", "95%", "98%", "100%"] },
			{ id: "remind", label: tr("活跃提醒", "Break reminder"), description: tr("累计实际工作时间达到间隔后提醒休息。", "Remind to take a break every N active hours."), currentValue: settingValue("remind"), values: ["off", "1h", "2h", "3h", "4h", "6h"] },
			...FEATURE_FLAGS.map((name): SettingItem => ({
				id: `feature:${name}`,
				label: labels[name],
				description: tr(`auto 跟随当前模式；on/off 覆盖模式默认值。内部键：${name}`, `auto follows mode; on/off overrides. Key: ${name}`),
				currentValue: settingValue(`feature:${name}`),
				values: ["auto", "on", "off"],
			})),
		];

		let previewTimer: ReturnType<typeof setInterval> | null = null;
		try {
			await ctx.ui.custom(
				(tui, theme, _kb, done) => {
					const container = new Container();
					const title = new Text(theme.fg("accent", theme.bold(tr("Activity 设置", "Activity Settings"))) + "\n" + theme.fg("dim", configPath()), 1, 0);
					const preview = new Text("", 1, 1);
					let previewTick = 0;
					const pickPreviewPool = () => {
						const l = activeLang();
						const base = l === "en" ? THINKING_PHRASES_EN : THINKING_PHRASES_ZH;
						return config.customPhrases?.length ? [...base, ...config.customPhrases] : base;
					};
					let previewPhrase = featureOn("phrases") ? pick(pickPreviewPool()) : tr("思考中", "Thinking");

					const refreshPreview = () => {
						if (previewTick % THINKING_PHRASE_TICKS === 0) {
							previewPhrase = featureOn("phrases")
								? pickDifferent(pickPreviewPool(), previewPhrase)
								: tr("思考中", "Thinking");
						}
						const presetName = config.frames === "random" ? (resolvedPreset ?? DEFAULT_PRESET) : config.frames;
						const preset = FRAME_PRESETS[presetName] ?? FRAME_PRESETS[DEFAULT_PRESET]!;
						const frameIndex = Math.floor((previewTick * TICK_MS) / preset.intervalMs) % preset.frames.length;
						const frame = theme.fg("accent", preset.frames[frameIndex]!);
						const text = featureOn("shimmer")
							? shimmer(previewPhrase, previewTick, accentHexOf(ctx), ctx)
							: theme.fg("accent", previewPhrase);
						const randomHint = config.frames === "random" ? theme.fg("dim", `  random→${presetName}`) : "";
						preview.setText(`${theme.fg("dim", tr("实时预览", "Live preview"))}\n${frame} ${text}${randomHint}`);
					};

					let settingsList: SettingsList;
					settingsList = new SettingsList(
						items,
						12,
						getSettingsListTheme(),
						(id, value) => {
							const previous = settingValue(id);
							if (!persistConfig(configWithSetting(id, value), ctx)) {
								settingsList.updateValue(id, previous);
								return;
							}
							settingsList.updateValue(id, settingValue(id));
							settingsList.updateValue("warn", settingValue("warn"));
							settingsList.updateValue("danger", settingValue("danger"));
							refreshAfterConfigChange(ctx);
							previewPhrase = featureOn("phrases") ? pick(pickPreviewPool()) : tr("思考中", "Thinking");
							refreshPreview();
							tui.requestRender();
						},
						() => done(undefined),
						{ enableSearch: true },
					);

					container.addChild(title);
					container.addChild(preview);
					container.addChild(settingsList);
					refreshPreview();
					previewTimer = unrefTimer(
						setInterval(() => {
							previewTick++;
							refreshPreview();
							tui.requestRender();
						}, TICK_MS),
					);

					return {
						render: (width: number) => container.render(width),
						invalidate: () => container.invalidate(),
						handleInput: (data: string) => {
							settingsList.handleInput(data);
							tui.requestRender();
						},
						handleMouse: (event: TuiMouseEvent) => {
							const result = (container as { handleMouse?: (ev: TuiMouseEvent) => { handled?: boolean; render?: boolean } | undefined }).handleMouse?.(event);
							if (result?.handled && result.render !== false) tui.requestRender();
							return result;
						},
					};
				},
				{ blocked: { kind: "question", message: tr("Activity 设置", "Activity Settings") } },
			);
		} finally {
			if (previewTimer) clearInterval(previewTimer);
		}
	};

	const runDoctor = (ctx: ExtensionContext) => {
		const lines: string[] = [];
		let hasFailure = false;
		let hasWarning = false;
		const ok = (text: string) => lines.push(`✓ ${text}`);
		const warn = (text: string) => { hasWarning = true; lines.push(`⚠ ${text}`); };
		const fail = (text: string) => { hasFailure = true; lines.push(`✗ ${text}`); };

		const loaded = readConfig(activeLang());
		if (loaded.error) fail(tr(`配置解析失败：${loaded.error}`, `Config parse failed: ${loaded.error}`));
		else ok(tr(`配置可解析：${configPath()}`, `Config parsed: ${configPath()}`));

		const invalidFields: string[] = [];
		const raw = loaded.raw;
		if (raw.mode !== undefined && raw.mode !== "lively" && raw.mode !== "minimal") invalidFields.push("mode");
		if (raw.lang !== undefined && raw.lang !== "auto" && raw.lang !== "zh" && raw.lang !== "en") invalidFields.push("lang");
		if (raw.narrationDisplay !== undefined && raw.narrationDisplay !== "show" && raw.narrationDisplay !== "dim" && raw.narrationDisplay !== "hide") {
			invalidFields.push("narrationDisplay");
		}
		for (const key of ["narrate", "debugLog", "showTokPerSec"] as const) {
			if (raw[key] !== undefined && typeof raw[key] !== "boolean") invalidFields.push(key);
		}
		for (const [key, min, max] of [
			["contextWarnAt", 0, 100],
			["contextDangerAt", 0, 100],
			["workRemindAt", 0, 24],
		] as const) {
			const value = raw[key];
			if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)) {
				invalidFields.push(key);
			}
		}
		if (raw.customPhrases !== undefined && (!Array.isArray(raw.customPhrases) || raw.customPhrases.some((value) => typeof value !== "string" || !value.trim()))) {
			invalidFields.push("customPhrases");
		}
		if (raw.customActions !== undefined) {
			const actionsValid = !!raw.customActions && typeof raw.customActions === "object" && !Array.isArray(raw.customActions) &&
				Object.entries(raw.customActions as Record<string, unknown>).every(([name, values]) =>
					!!name.trim() && Array.isArray(values) && values.length > 0 && values.every((value) => typeof value === "string" && !!value.trim()));
			if (!actionsValid) invalidFields.push("customActions");
		}
		if (raw.features !== undefined) {
			const featuresValid = !!raw.features && typeof raw.features === "object" && !Array.isArray(raw.features) &&
				Object.values(raw.features as Record<string, unknown>).every((value) => typeof value === "boolean");
			if (!featuresValid) invalidFields.push("features");
		}
		if (invalidFields.length > 0) {
			warn(tr(`配置值无效，运行时会忽略：${[...new Set(invalidFields)].join(", ")}`, `Invalid config fields ignored at runtime: ${[...new Set(invalidFields)].join(", ")}`));
		} else {
			ok(tr("配置字段类型与范围有效", "Config field types and ranges valid"));
		}

		const rawFrames = loaded.raw.frames;
		if (rawFrames !== undefined && (typeof rawFrames !== "string" || (rawFrames !== "random" && !FRAME_PRESETS[rawFrames]))) {
			warn(tr(`配置中的 frames 无效：${String(rawFrames)}`, `Invalid frames preset in config: ${String(rawFrames)}`));
		} else {
			ok(tr(`当前预设：${loaded.cfg.frames}`, `Active preset: ${loaded.cfg.frames}`));
		}
		const rawWarn = typeof loaded.raw.contextWarnAt === "number" ? loaded.raw.contextWarnAt : 80;
		const rawDanger = typeof loaded.raw.contextDangerAt === "number" ? loaded.raw.contextDangerAt : 95;
		if (rawWarn > 0 && rawDanger > 0 && rawDanger < rawWarn) {
			warn(tr(`危险阈值 ${rawDanger}% 低于预警阈值 ${rawWarn}%，运行时会自动校正`, `Danger threshold ${rawDanger}% < warn ${rawWarn}%; clamped at runtime`));
		} else {
			const warnLabel = rawWarn === 0 ? "off" : `${rawWarn}%`;
			const dangerLabel = rawDanger === 0 ? "off" : `${rawDanger}%`;
			ok(tr(`上下文阈值：${warnLabel} / ${dangerLabel}`, `Context thresholds: ${warnLabel} / ${dangerLabel}`));
		}

		const invalidPresets = Object.entries(FRAME_PRESETS).filter(([, preset]) =>
			preset.frames.length === 0 || !Number.isFinite(preset.intervalMs) || preset.intervalMs <= 0);
		if (!FRAME_PRESETS[DEFAULT_PRESET]) fail(tr(`默认预设不存在：${DEFAULT_PRESET}`, `Default preset missing: ${DEFAULT_PRESET}`));
		else if (invalidPresets.length > 0) fail(tr(`无效预设：${invalidPresets.map(([name]) => name).join(", ")}`, `Invalid presets: ${invalidPresets.map(([name]) => name).join(", ")}`));
		else ok(tr(`动画预设：${Object.keys(FRAME_PRESETS).length} 个，结构完整`, `Frame presets: ${Object.keys(FRAME_PRESETS).length}, valid`));

		const unknownFeatures = loaded.raw.features && typeof loaded.raw.features === "object" && !Array.isArray(loaded.raw.features)
			? Object.keys(loaded.raw.features as Record<string, unknown>).filter((name) => !(FEATURE_FLAGS as readonly string[]).includes(name))
			: [];
		if (unknownFeatures.length > 0) warn(tr(`未知特性键：${unknownFeatures.join(", ")}`, `Unknown feature flags: ${unknownFeatures.join(", ")}`));
		else ok(tr("特性开关键有效", "Feature flag keys valid"));

		const themeObj = ctx.ui.theme as { appearance?: string; getColorMode?: () => string };
		const appearance = themeObj.appearance ?? "dark";
		const colorMode = typeof themeObj.getColorMode === "function" ? themeObj.getColorMode() : "truecolor";
		const themeHex = accentHexOf(ctx);
		if (themeHex) ok(tr(`主题 accent：#${themeHex}（${appearance}, ${colorMode}）`, `Theme accent: #${themeHex} (${appearance}, ${colorMode})`));
		else warn(tr(`主题 accent 非真彩输出（${colorMode}），星辉会回退为主题纯色`, `Theme accent is not truecolor (${colorMode}); shimmer falls back to solid accent`));

		const probePath = path.join(path.dirname(configPath()), `.working-activity-doctor-${process.pid}-${Date.now()}.tmp`);
		try {
			fs.mkdirSync(path.dirname(configPath()), { recursive: true });
			fs.writeFileSync(probePath, "ok\n", { encoding: "utf8", flag: "wx" });
			fs.unlinkSync(probePath);
			if (fs.existsSync(configPath())) fs.accessSync(configPath(), fs.constants.R_OK | fs.constants.W_OK);
			ok(tr("配置目录与文件可读写", "Config directory and file writable"));
		} catch (error) {
			try { if (fs.existsSync(probePath)) fs.unlinkSync(probePath); } catch {}
			fail(tr(`持久化权限失败：${errorText(error)}`, `Persistence check failed: ${errorText(error)}`));
		}

		ctx.ui.notify(`Activity Doctor\n${lines.join("\n")}`, hasFailure ? "error" : hasWarning ? "warning" : "info");
	};

	// ─── /activity 命令与自动补全 ─────────────────────────────────

	const SUBCOMMANDS: Array<{ name: string; zh: string; en: string }> = [
		{ name: "settings", zh: "打开交互设置面板", en: "Open interactive settings panel" },
		{ name: "doctor", zh: "诊断配置、主题与预设", en: "Check config, theme & presets" },
		{ name: "frames", zh: "切换指示器动画预设", en: "Switch spinner frame preset" },
		{ name: "mode", zh: "切换 lively / minimal 模式", en: "Switch lively / minimal mode" },
		{ name: "lang", zh: "切换语言 auto / zh / en", en: "Set language: auto / zh / en" },
		{ name: "narrate", zh: "开关 ⏵ 模型自述", en: "Toggle ⏵ model self-narration" },
		{ name: "narration", zh: "聊天区 ⏵ 显示模式 show / dim / hide", en: "Chat ⏵ display: show / dim / hide" },
		{ name: "feature", zh: "开关单个特性", en: "Toggle individual feature flag" },
		{ name: "status", zh: "查看当前全部配置", en: "Show active configuration" },
		{ name: "warn", zh: "设置上下文预警阈值 (0-100)", en: "Set context warn threshold (0-100)" },
		{ name: "danger", zh: "设置上下文危险阈值 (0-100)", en: "Set context danger threshold (0-100)" },
		{ name: "tps", zh: "开关流式 ~tok/s 估算", en: "Toggle streaming ~tok/s estimate" },
		{ name: "remind", zh: "设置累计活跃提醒小时 (0-24)", en: "Set break reminder hours (0-24)" },
		{ name: "phrase", zh: "管理自定义思考短语", en: "Manage custom thinking phrases" },
		{ name: "stats", zh: "查看本轮与会话统计", en: "Show turn & session statistics" },
		{ name: "config", zh: "导出或导入配置 JSON", en: "Export or import config JSON" },
	];

	function getActivityCompletions(argumentPrefix: string): AutocompleteItem[] | null {
		const lang = activeLang();
		const hasTrailingSpace = /\s$/.test(argumentPrefix);
		const trimmed = argumentPrefix.trim();
		const tokens = trimmed ? trimmed.split(/\s+/) : [];

		if (tokens.length === 0 || (tokens.length === 1 && !hasTrailingSpace)) {
			const prefix = (tokens[0] ?? "").toLowerCase();
			const matches = SUBCOMMANDS
				.filter((s) => s.name.startsWith(prefix))
				.map((s): AutocompleteItem => ({
					value: s.name,
					label: s.name,
					description: lang === "en" ? s.en : s.zh,
				}));
			return matches.length > 0 ? matches : null;
		}

		const sub = tokens[0]!.toLowerCase();
		const argIdx = hasTrailingSpace ? tokens.length : tokens.length - 1;
		const current = hasTrailingSpace ? "" : (tokens[tokens.length - 1] ?? "").toLowerCase();
		const makeItems = (base: string, candidates: Array<{ v: string; desc?: string }>): AutocompleteItem[] | null => {
			const filtered = candidates
				.filter((c) => c.v.toLowerCase().startsWith(current))
				.map((c): AutocompleteItem => ({
					value: `${base} ${c.v}`,
					label: c.v,
					...(c.desc ? { description: c.desc } : {}),
				}));
			return filtered.length > 0 ? filtered : null;
		};

		if (argIdx === 1) {
			if (sub === "frames") {
				return makeItems("frames", [
					{ v: "random", desc: tr("每轮随机预设", "Random per turn") },
					...Object.entries(FRAME_PRESETS).map(([name, p]) => ({ v: name, desc: p.frames.slice(0, 4).join(" ") })),
				]);
			}
			if (sub === "mode") return makeItems("mode", [{ v: "lively" }, { v: "minimal" }]);
			if (sub === "lang") return makeItems("lang", [{ v: "auto" }, { v: "zh" }, { v: "en" }]);
			if (sub === "narrate") return makeItems("narrate", [{ v: "on" }, { v: "off" }]);
			if (sub === "narration") {
				return makeItems("narration", [
					{ v: "show", desc: tr("原样显示", "Show as-is") },
					{ v: "dim", desc: tr("弱化引用显示", "Dim as blockquote") },
					{ v: "hide", desc: tr("聊天区隐藏 ⏵ 行", "Hide ⏵ lines in chat") },
				]);
			}
			if (sub === "tps") return makeItems("tps", [{ v: "on" }, { v: "off" }]);
			if (sub === "phrase") return makeItems("phrase", [{ v: "add" }, { v: "list" }]);
			if (sub === "config") return makeItems("config", [{ v: "export" }, { v: "import" }]);
			if (sub === "warn") return makeItems("warn", ["0", "70", "80", "85", "90", "95"].map((v) => ({ v })));
			if (sub === "danger") return makeItems("danger", ["0", "90", "95", "98", "100"].map((v) => ({ v })));
			if (sub === "remind") return makeItems("remind", ["0", "1", "2", "3", "4", "6"].map((v) => ({ v })));
			if (sub === "feature") {
				const labels = lang === "en" ? FEATURE_LABELS_EN : FEATURE_LABELS_ZH;
				return makeItems("feature", FEATURE_FLAGS.map((f) => ({ v: f, desc: labels[f] })));
			}
		}

		if (argIdx === 2 && sub === "feature") {
			const flag = tokens[1]!;
			if ((FEATURE_FLAGS as readonly string[]).includes(flag)) {
				return makeItems(`feature ${flag}`, [{ v: "on" }, { v: "off" }, { v: "auto" }]);
			}
		}

		return null;
	}

	pi.registerCommand("activity", {
		description: "Working line: /activity [settings|doctor|mode|lang|feature|status|warn|danger|tps|remind|phrase|stats|frames|narrate|narration|config]",
		getArgumentCompletions: getActivityCompletions,
		handler: async (args, ctx) => {
			const apply = (name: string) => {
				if (!persistConfig({ ...config, frames: name }, ctx)) return;
				resolvedPreset = null;
				applyFrames(ctx, true);
				ctx.ui.notify(tr(`指示器已切换：${name}`, `Working indicator switched: ${name}`), "info");
			};

			const trimmedArgs = args.trim();
			const parts = trimmedArgs.split(/\s+/).filter(Boolean);

			if (parts[0] === "settings") {
				await openSettings(ctx);
				return;
			}

			if (parts[0] === "doctor") {
				runDoctor(ctx);
				return;
			}

			if (parts[0] === "lang") {
				if (!parts[1]) {
					ctx.ui.notify(
						tr(`当前语言：${config.lang ?? "auto"}（生效：${activeLang()}，/activity lang auto|zh|en 切换）`, `Language: ${config.lang ?? "auto"} (active: ${activeLang()}; use /activity lang auto|zh|en)`),
						"info",
					);
					return;
				}
				if (parts[1] !== "auto" && parts[1] !== "zh" && parts[1] !== "en") {
					ctx.ui.notify(tr("用法：/activity lang auto|zh|en", "Usage: /activity lang auto|zh|en"), "warning");
					return;
				}
				if (!persistConfig({ ...config, lang: parts[1] }, ctx)) return;
				refreshAfterConfigChange(ctx);
				ctx.ui.notify(
					tr(`语言已切换为 ${parts[1]}（生效：${activeLang()}）`, `Language set to ${parts[1]} (active: ${activeLang()})`),
					"info",
				);
				return;
			}

			if (parts[0] === "narration") {
				if (!parts[1]) {
					ctx.ui.notify(
						tr(`聊天区 ⏵ 显示：${config.narrationDisplay ?? "show"}（/activity narration show|dim|hide 切换）`, `Chat ⏵ display: ${config.narrationDisplay ?? "show"} (use /activity narration show|dim|hide)`),
						"info",
					);
					return;
				}
				if (parts[1] !== "show" && parts[1] !== "dim" && parts[1] !== "hide") {
					ctx.ui.notify(tr("用法：/activity narration show|dim|hide", "Usage: /activity narration show|dim|hide"), "warning");
					return;
				}
				if (!persistConfig({ ...config, narrationDisplay: parts[1] }, ctx)) return;
				ctx.ui.notify(
					tr(`聊天区 ⏵ 自述显示已设为：${parts[1]}`, `Chat ⏵ narration display set to: ${parts[1]}`),
					"info",
				);
				return;
			}

			if (parts[0] === "status") {
				const lang = activeLang();
				const overrides = Object.entries(config.features ?? {}).map(([k, v]) => `${k}:${v ? (lang === "en" ? "on" : "开") : (lang === "en" ? "off" : "关")}`);
				const liveModel = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : (currentModelId || tr("未知", "unknown"));
				const warnVal = (config.contextWarnAt ?? 80) === 0 ? "off" : `${config.contextWarnAt ?? 80}%`;
				const dangerVal = (config.contextDangerAt ?? 95) === 0 ? "off" : `${config.contextDangerAt ?? 95}%`;
				const lines = [
					tr(`🎭 模式：${config.mode ?? "lively"}`, `🎭 Mode: ${config.mode ?? "lively"}`),
					tr(`🌐 语言：${config.lang ?? "auto"}(${lang})`, `🌐 Lang: ${config.lang ?? "auto"}(${lang})`),
					tr(`🤖 当前模型：${liveModel}`, `🤖 Model: ${liveModel}`),
					tr(`🎨 动画预设：${config.frames}`, `🎨 Frames: ${config.frames}`),
					tr(`📝 模型自述：${config.narrate ? "开" : "关"}（聊天:${config.narrationDisplay ?? "show"}）`, `📝 Narrate: ${config.narrate ? "on" : "off"} (chat:${config.narrationDisplay ?? "show"})`),
					tr(`⚠ 上下文预警：${warnVal}`, `⚠ Warn: ${warnVal}`),
					tr(`🚨 危险阈值：${dangerVal}`, `🚨 Danger: ${dangerVal}`),
					tr(`⚡ ~tok/s 显示：${config.showTokPerSec ? "开" : "关"}`, `⚡ ~tok/s: ${config.showTokPerSec ? "on" : "off"}`),
					tr(`☕ 工作提醒：${(config.workRemindAt ?? 3) > 0 ? `${config.workRemindAt ?? 3}h` : "关"}`, `☕ Remind: ${(config.workRemindAt ?? 3) > 0 ? `${config.workRemindAt ?? 3}h` : "off"}`),
					tr(`🔧 自定义映射：${config.customActions ? Object.keys(config.customActions).join(", ") : "无"}`, `🔧 Custom actions: ${config.customActions ? Object.keys(config.customActions).join(", ") : "none"}`),
					tr(`💬 自定义短语：${config.customPhrases?.length ?? 0} 条`, `💬 Custom phrases: ${config.customPhrases?.length ?? 0}`),
					...(overrides.length > 0 ? [tr(`🎚 特性覆盖：${overrides.join(" · ")}`, `🎚 Overrides: ${overrides.join(" · ")}`)] : []),
				];
				ctx.ui.notify(lines.join(" · "), "info");
				return;
			}

			if (parts[0] === "mode") {
				if (!parts[1]) {
					ctx.ui.notify(tr(`当前模式：${config.mode ?? "lively"}（/activity mode lively|minimal 切换）`, `Current mode: ${config.mode ?? "lively"} (/activity mode lively|minimal)`), "info");
					return;
				}
				if (parts[1] !== "lively" && parts[1] !== "minimal") {
					ctx.ui.notify(tr("用法：/activity mode lively|minimal", "Usage: /activity mode lively|minimal"), "warning");
					return;
				}
				if (!persistConfig({ ...config, mode: parts[1] }, ctx)) return;
				refreshAfterConfigChange(ctx);
				ctx.ui.notify(
					parts[1] === "minimal"
						? tr("极简模式：只显示真实工具 + 计时 + 预警，无俏皮文案", "Minimal mode: real tools, timers & warnings only")
						: tr("活力模式：全套俏皮文案 + 彩蛋", "Lively mode: full playful phrases & easter eggs"),
					"info",
				);
				return;
			}

			if (parts[0] === "feature") {
				const lang = activeLang();
				if (!parts[1]) {
					const lines = FEATURE_FLAGS.map((f) =>
						`${f}:${featureOn(f) ? (lang === "en" ? "on" : "开") : (lang === "en" ? "off" : "关")}${config.features?.[f] !== undefined ? "*" : ""}`,
					);
					ctx.ui.notify(tr(`特性（*=手动覆盖模式默认）：${lines.join(" · ")}`, `Features (*=override): ${lines.join(" · ")}`), "info");
					return;
				}
				const name = parts[1];
				if (!(FEATURE_FLAGS as readonly string[]).includes(name)) {
					ctx.ui.notify(tr(`未知特性「${name}」，可用：${FEATURE_FLAGS.join(" / ")}`, `Unknown feature "${name}". Available: ${FEATURE_FLAGS.join(" / ")}`), "warning");
					return;
				}
				if (parts[2] === "auto") {
					const features = { ...config.features };
					delete features[name];
					if (!persistConfig({ ...config, features }, ctx)) return;
					refreshAfterConfigChange(ctx);
					ctx.ui.notify(tr(`${name} 已恢复跟随模式（当前${featureOn(name) ? "开" : "关"}）`, `${name} reset to auto (${featureOn(name) ? "on" : "off"})`), "info");
					return;
				}
				if (parts[2] !== "on" && parts[2] !== "off") {
					ctx.ui.notify(tr(`用法：/activity feature ${name} on|off|auto`, `Usage: /activity feature ${name} on|off|auto`), "warning");
					return;
				}
				if (!persistConfig({ ...config, features: { ...config.features, [name]: parts[2] === "on" } }, ctx)) return;
				refreshAfterConfigChange(ctx);
				ctx.ui.notify(tr(`${name} 已${parts[2] === "on" ? "开启" : "关闭"}`, `${name} turned ${parts[2]}`), "info");
				return;
			}

			if (parts[0] === "warn") {
				const n = Number(parts[1]);
				if (!Number.isFinite(n) || n < 0 || n > 100) {
					ctx.ui.notify(tr("用法：/activity warn <0-100>，0=关闭预警", "Usage: /activity warn <0-100> (0=off)"), "warning");
					return;
				}
				const previousDanger = config.contextDangerAt ?? 95;
				const nextDanger = n > 0 && previousDanger > 0 ? Math.max(n, previousDanger) : previousDanger;
				if (!persistConfig({ ...config, contextWarnAt: n, contextDangerAt: nextDanger }, ctx)) return;
				lastContextCheckMs = 0;
				refreshContextUsage(ctx, Date.now(), true);
				ctx.ui.notify(
					n === 0
						? tr("上下文预警已关闭（危险阈值保持独立生效）", "Context warning disabled (danger threshold stays independent)")
						: tr(
							`上下文预警阈值已设为 ${n}%${nextDanger > previousDanger ? `，危险阈值同步为 ${nextDanger}%` : ""}`,
							`Context warn set to ${n}%${nextDanger > previousDanger ? ` (danger raised to ${nextDanger}%)` : ""}`,
						),
					"info",
				);
				return;
			}

			if (parts[0] === "danger") {
				const n = Number(parts[1]);
				const warnAt = config.contextWarnAt ?? 80;
				const minDanger = warnAt > 0 ? warnAt : 0;
				if (!Number.isFinite(n) || n < 0 || n > 100 || (n > 0 && n < minDanger)) {
					ctx.ui.notify(tr(`用法：/activity danger <0|${minDanger}-100>`, `Usage: /activity danger <0|${minDanger}-100>`), "warning");
					return;
				}
				if (!persistConfig({ ...config, contextDangerAt: n }, ctx)) return;
				lastContextCheckMs = 0;
				refreshContextUsage(ctx, Date.now(), true);
				ctx.ui.notify(
					n === 0
						? tr("上下文危险阈值已关闭", "Context danger threshold disabled")
						: tr(`上下文危险阈值已设为 ${n}%`, `Context danger threshold set to ${n}%`),
					"info",
				);
				return;
			}

			if (parts[0] === "tps") {
				if (parts[1] !== "on" && parts[1] !== "off") {
					ctx.ui.notify(tr("用法：/activity tps on|off", "Usage: /activity tps on|off"), "warning");
					return;
				}
				const on = parts[1] === "on";
				if (!persistConfig({ ...config, showTokPerSec: on }, ctx)) return;
				if (!on) {
					currentTps = 0;
					tokBucket = 0;
					tokBucketStartMs = 0;
				}
				ctx.ui.notify(on ? tr("~tok/s 显示已开启（流式估算）", "~tok/s enabled (streaming estimate)") : tr("~tok/s 显示已关闭", "~tok/s disabled"), "info");
				return;
			}

			if (parts[0] === "remind") {
				const hours = Number(parts[1]);
				if (!Number.isFinite(hours) || hours < 0 || hours > 24) {
					ctx.ui.notify(tr("用法：/activity remind <0-24>，0=关闭", "Usage: /activity remind <0-24> (0=off)"), "warning");
					return;
				}
				if (!persistConfig({ ...config, workRemindAt: hours }, ctx)) return;
				ctx.ui.notify(
					hours === 0
						? tr("累计活跃提醒已关闭", "Break reminder disabled")
						: tr(`每累计活跃 ${hours} 小时提醒一次`, `Break reminder set to every ${hours}h active`),
					"info",
				);
				return;
			}

			if (parts[0] === "phrase") {
				if (parts[1] === "add" && parts.length > 2) {
					const phrase = parts.slice(2).join(" ").trim();
					if (phrase.length > 48) {
						ctx.ui.notify(tr("短语最长 48 个字符", "Phrase max length is 48 characters"), "warning");
						return;
					}
					if ((config.customPhrases ?? []).includes(phrase)) {
						ctx.ui.notify(tr("这条短语已经在池子里了", "Phrase already exists"), "info");
						return;
					}
					if (!persistConfig({ ...config, customPhrases: [...(config.customPhrases ?? []), phrase] }, ctx)) return;
					ctx.ui.notify(tr(`已添加自定义短语：${phrase}`, `Added custom phrase: ${phrase}`), "info");
					return;
				}
				if (parts[1] === "list") {
					const list = config.customPhrases ?? [];
					ctx.ui.notify(
						list.length > 0
							? tr(`自定义短语（${list.length}）：${list.join(" / ")}`, `Custom phrases (${list.length}): ${list.join(" / ")}`)
							: tr("暂无自定义短语，用 /activity phrase add <文案> 添加", "No custom phrases yet. Use /activity phrase add <text>"),
						"info",
					);
					return;
				}
				ctx.ui.notify(tr("用法：/activity phrase add <文案> · /activity phrase list", "Usage: /activity phrase add <text> | list"), "info");
				return;
			}

			if (parts[0] === "stats") {
				flushClock(Date.now());
				reconcileSessionUsage(ctx, true);
				const lang = activeLang();
				const thinkSec = Math.round(thinkingMs / 1000);
				const toolSec = Math.round(toolMs / 1000);
				const activeLabel = fmtTime(sessionActiveMs);
				const lines: string[] = [];
				lines.push(
					lang === "en"
						? `📊 Turn: ${toolCount} tool${toolCount === 1 ? "" : "s"} · thought ${thinkSec}s worked ${toolSec}s${currentTps > 0 ? ` · ~${currentTps} tok/s` : ""} · max combo ${maxStreak} · subagents ${subagentTotal}`
						: `📊 本轮：${toolCount} 工具 · 想 ${thinkSec}s 干 ${toolSec}s${currentTps > 0 ? ` · ~${currentTps} tok/s` : ""} · 连击峰值 ${maxStreak} · 子代理 ${subagentTotal}`,
				);
				if (featureOn("cost")) {
					const turnTotalTok = turnInputTokens + turnOutputTokens + turnCacheRead + turnCacheWrite;
					const sessionTotalTok = sessionInputTokens + sessionOutputTokens + sessionCacheRead + sessionCacheWrite;
					if (turnTotalTok > 0 || turnCost > 0) {
						const cacheHit = turnInputTokens + turnCacheRead > 0
							? Math.round((turnCacheRead / (turnInputTokens + turnCacheRead)) * 100)
							: 0;
						lines.push(
							(lang === "en"
								? `💰 Turn ${fmtCost(turnCost)} · 🔥 ${fmtTokens(turnTotalTok)} tok`
								: `💰 本轮 ${fmtCost(turnCost)} · 🔥 ${fmtTokens(turnTotalTok)} tok`) +
								(turnCacheRead > 0 ? (lang === "en" ? ` · cache ${cacheHit}%` : ` · 缓存命中 ${cacheHit}%`) : "") +
								(turnReasoningTokens > 0 ? (lang === "en" ? ` · 🧠 reasoning ${fmtTokens(turnReasoningTokens)}` : ` · 🧠 思考 ${fmtTokens(turnReasoningTokens)}`) : ""),
						);
					}
					if (sessionCost > 0 || sessionTotalTok > 0 || sessionActiveMs > 0) {
						lines.push(
							lang === "en"
								? `📈 Session ${fmtCost(sessionCost)} · ${fmtTokens(sessionTotalTok)} tok · active ${activeLabel}`
								: `📈 会话累计 ${fmtCost(sessionCost)} · ${fmtTokens(sessionTotalTok)} tok · 已活跃 ${activeLabel}`,
						);
					}
				}
				ctx.ui.notify(lines.join("\n"), "info");
				return;
			}

			if (parts[0] === "narrate") {
				if (!parts[1]) {
					ctx.ui.notify(tr(`模型自述：${config.narrate ? "开" : "关"}（/activity narrate on|off 切换）`, `Self-narration: ${config.narrate ? "on" : "off"} (/activity narrate on|off)`), "info");
					return;
				}
				const on = parts[1] === "on";
				if (!on && parts[1] !== "off") {
					ctx.ui.notify(tr("用法：/activity narrate on|off", "Usage: /activity narrate on|off"), "warning");
					return;
				}
				if (!persistConfig({ ...config, narrate: on }, ctx)) return;
				if (!on) {
					narratedStatus = null;
					recentText = "";
				}
				ctx.ui.notify(
					on
						? tr("模型自述已开启：模型会在步骤前写「⏵ 短语」，状态栏优先显示", "Self-narration enabled: model emits ⏵ status lines")
						: tr("模型自述已关闭：回到预设文案模式", "Self-narration disabled"),
					"info",
				);
				return;
			}

			if (parts[0] === "config") {
				const baseCwd = typeof ctx.cwd === "string" && ctx.cwd.trim() ? ctx.cwd : process.cwd();
				if (parts[1] === "export") {
					try {
						const out = path.join(baseCwd, "working-activity.export.json");
						fs.writeFileSync(out, JSON.stringify({ ...unknownRawKeys(rawConfig), ...config }, null, 2) + "\n", "utf8");
						ctx.ui.notify(tr(`配置已导出：${out}`, `Config exported: ${out}`), "info");
					} catch (error) {
						ctx.ui.notify(tr(`导出失败：${errorText(error)}`, `Export failed: ${errorText(error)}`), "error");
					}
					return;
				}
				if (parts[1] === "import") {
					// 保留含空格的 Windows/macOS/Linux 路径并剥离成对引号，按 ctx.cwd 解析
					let rawFile = trimmedArgs.replace(/^config\s+import\b/i, "").trim();
					if ((rawFile.startsWith('"') && rawFile.endsWith('"')) || (rawFile.startsWith("'") && rawFile.endsWith("'"))) {
						rawFile = rawFile.slice(1, -1).trim();
					}
					if (!rawFile) {
						ctx.ui.notify(tr("用法：/activity config import <路径>", "Usage: /activity config import <path>"), "warning");
						return;
					}
					try {
						const resolvedFile = path.resolve(baseCwd, rawFile);
						const text = fs.readFileSync(resolvedFile, "utf8");
						const result = parseConfigObject(JSON.parse(text) as unknown, activeLang());
						if (result.error) {
							ctx.ui.notify(tr(`导入失败：${result.error}`, `Import failed: ${result.error}`), "error");
							return;
						}
						const cleanRaw = unknownRawKeys(result.raw);
						writeConfig(result.cfg, cleanRaw);
						config = result.cfg;
						rawConfig = { ...cleanRaw, ...(result.cfg as Record<string, unknown>) };
						configReadError = null;
						refreshAfterConfigChange(ctx);
						ctx.ui.notify(tr("配置已导入并生效", "Config imported and applied"), "info");
					} catch (error) {
						ctx.ui.notify(tr(`导入失败：${errorText(error)}`, `Import failed: ${errorText(error)}`), "error");
					}
					return;
				}
				ctx.ui.notify(tr("用法：/activity config export | config import <路径>", "Usage: /activity config export | import <path>"), "info");
				return;
			}

			if (parts[0] === "frames" && parts[1]) {
				const name = parts[1].toLowerCase();
				if (name !== "random" && !FRAME_PRESETS[name]) {
					ctx.ui.notify(
						tr(`未知预设「${name}」，可用：random / ${Object.keys(FRAME_PRESETS).join(" / ")}`, `Unknown preset "${name}". Available: random / ${Object.keys(FRAME_PRESETS).join(" / ")}`),
						"warning",
					);
					return;
				}
				apply(name);
				return;
			}

			const currentMark = tr("  ← 当前", "  ← current");
			const labels = Object.entries(FRAME_PRESETS).map(
				([name, p]) => `${name.padEnd(10)} ${p.frames.slice(0, 5).join(" ")}${name === config.frames ? currentMark : ""}`,
			);
			labels.unshift(`random     ${tr("每次随机", "Random each turn")}${config.frames === "random" ? currentMark : ""}`);
			const choice = await ctx.ui.select(tr("选择指示器动画：", "Select working indicator:"), labels, { blockedKind: "question" });
			if (!choice) return;
			const name = choice.split(/\s+/)[0]!;
			if (name === "random" || FRAME_PRESETS[name]) apply(name);
		},
	});
}
