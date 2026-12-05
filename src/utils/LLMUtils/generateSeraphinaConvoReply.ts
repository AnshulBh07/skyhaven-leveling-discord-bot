import { GenerateContentConfig, ThinkingConfig } from "@google/genai";
import ChatMemory from "../../models/chatMemorySchema";
import {
	appendChatMemoryTurn,
	CHAT_MEMORY_MAX_HISTORY,
	sanitizeChatHistory,
} from "../chatMemoryUtils";
import {
	ConversationFailureStage,
	ConversationOutcome,
	EmptyResponseMetadata,
	EmptyResponseSafetyRating,
	formatSafeConversationKey,
	GeminiConcurrencyError,
	geminiConcurrencyLimiter,
	getConvoExecutionContext,
	logConversationDiagnostics,
} from "../conversationQueue";
import { moodType } from "../interfaces";
import { aiModel, conversationSystemPrompt, genAI } from "./seraphinaPrompt";
import { TRANSLATION_FAILURE_MESSAGE } from "./translateMinecraftMessage";

const MAX_HISTORY = CHAT_MEMORY_MAX_HISTORY;

export const CONVO_FALLBACK_REPLY =
	"⚠️ Seraphina fell out of sync with the divine stream. Try again shortly.";
export const CONVO_BUSY_REPLY =
	"⏳ Hold on, I'm still catching up on your previous messages. Try again in a moment.";
export const CONVO_TIMEOUT_REPLY =
	"⏳ Seraphina took too long to respond. Please try again shortly.";
export const CONVO_QUOTA_REPLY =
	"⚠️ Seraphina is resting right now due to high demand. Try again later.";

const ALL_FALLBACK_REPLIES = new Set<string>([
	CONVO_FALLBACK_REPLY,
	CONVO_BUSY_REPLY,
	CONVO_TIMEOUT_REPLY,
	CONVO_QUOTA_REPLY,
	TRANSLATION_FAILURE_MESSAGE,
]);

export const isConvoFallbackReply = (text?: string | null): boolean => {
	if (typeof text !== "string") return false;
	return ALL_FALLBACK_REPLIES.has(text.trim());
};

const parsePositiveIntEnv = (envName: string, fallback: number): number => {
	const raw = process.env[envName];
	if (!raw) return fallback;
	const parsed = Number.parseInt(raw, 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export interface ConvoRuntimeConfig {
	timeoutMs: number;
	maxRetries: number;
	retryBaseDelayMs: number;
	retryMaxJitterMs: number;
}

export const DEFAULT_GEMINI_TIMEOUT_MS = parsePositiveIntEnv(
	"SERAPHINA_GEMINI_TIMEOUT_MS",
	20_000,
);
export const DEFAULT_GEMINI_MAX_RETRIES = 1;
export const DEFAULT_GEMINI_RETRY_BASE_DELAY_MS = 400;
export const DEFAULT_GEMINI_RETRY_MAX_JITTER_MS = 300;

let runtimeConfig: ConvoRuntimeConfig = {
	timeoutMs: DEFAULT_GEMINI_TIMEOUT_MS,
	maxRetries: DEFAULT_GEMINI_MAX_RETRIES,
	retryBaseDelayMs: DEFAULT_GEMINI_RETRY_BASE_DELAY_MS,
	retryMaxJitterMs: DEFAULT_GEMINI_RETRY_MAX_JITTER_MS,
};

export const configureConvoRuntime = (
	updates: Partial<ConvoRuntimeConfig>,
): void => {
	if (
		typeof updates.timeoutMs === "number" &&
		Number.isFinite(updates.timeoutMs) &&
		updates.timeoutMs > 0
	) {
		runtimeConfig.timeoutMs = Math.floor(updates.timeoutMs);
	}
	if (
		typeof updates.maxRetries === "number" &&
		Number.isFinite(updates.maxRetries) &&
		updates.maxRetries >= 0
	) {
		runtimeConfig.maxRetries = Math.floor(updates.maxRetries);
	}
	if (
		typeof updates.retryBaseDelayMs === "number" &&
		Number.isFinite(updates.retryBaseDelayMs) &&
		updates.retryBaseDelayMs >= 0
	) {
		runtimeConfig.retryBaseDelayMs = Math.floor(updates.retryBaseDelayMs);
	}
	if (
		typeof updates.retryMaxJitterMs === "number" &&
		Number.isFinite(updates.retryMaxJitterMs) &&
		updates.retryMaxJitterMs >= 0
	) {
		runtimeConfig.retryMaxJitterMs = Math.floor(updates.retryMaxJitterMs);
	}
};

export const getConvoRuntimeConfig = (): ConvoRuntimeConfig => ({
	...runtimeConfig,
});

export const resetConvoRuntimeConfig = (): void => {
	runtimeConfig = {
		timeoutMs: DEFAULT_GEMINI_TIMEOUT_MS,
		maxRetries: DEFAULT_GEMINI_MAX_RETRIES,
		retryBaseDelayMs: DEFAULT_GEMINI_RETRY_BASE_DELAY_MS,
		retryMaxJitterMs: DEFAULT_GEMINI_RETRY_MAX_JITTER_MS,
	};
};

/**
 * Builds a ThinkingConfig compatible with the installed @google/genai@1.8.0 SDK.
 * - @google/genai@1.8.0 serializes only `includeThoughts` and `thinkingBudget` (not `thinkingLevel`).
 * - Gemini 2.5 Flash models accept `thinkingBudget: 0` to disable thinking.
 * - Gemini 3.x models (including `gemini-3.5-flash-lite`) already default to the lowest
 *   thinking level (`minimal`) and do not use `thinkingBudget: 0`, so only `includeThoughts: false`
 *   is set to avoid thought-part leakage or 400 invalid-parameter rejections.
 */
export const buildConvoThinkingConfig = (
	model: string = aiModel,
): ThinkingConfig => {
	if (/^gemini-2\.5-flash/i.test(model)) {
		return {
			thinkingBudget: 0,
			includeThoughts: false,
		};
	}
	return {
		includeThoughts: false,
	};
};

class GeminiRequestTimeoutError extends Error {
	readonly timeoutMs: number;
	constructor(timeoutMs: number) {
		super(`Gemini request timed out after ${timeoutMs}ms`);
		this.name = "GeminiRequestTimeoutError";
		this.timeoutMs = timeoutMs;
	}
}

interface ClassifiedGeminiError {
	retryable: boolean;
	outcome: ConversationOutcome;
	failureStage: ConversationFailureStage;
	httpStatus: number | null;
	errorCode: string | null;
	userReply: string;
}

const extractHttpStatus = (err: any): number | null => {
	const direct = err?.status ?? err?.statusCode ?? err?.response?.status;
	if (typeof direct === "number" && Number.isFinite(direct)) {
		return direct;
	}
	if (typeof err?.message === "string") {
		const match = err.message.match(/"code"\s*:\s*(\d{3})/);
		if (match) {
			const parsed = Number.parseInt(match[1], 10);
			if (Number.isFinite(parsed)) return parsed;
		}
	}
	return null;
};

const extractErrorCode = (err: any): string | null => {
	if (typeof err?.code === "string" && err.code.trim().length > 0) {
		return err.code.trim();
	}
	if (typeof err?.cause?.code === "string" && err.cause.code.trim().length > 0) {
		return err.cause.code.trim();
	}
	if (typeof err?.name === "string" && err.name !== "Error") {
		return err.name;
	}
	return null;
};

const isDailyQuotaError = (err: any, httpStatus: number | null): boolean => {
	const msg = String(err?.message ?? "");
	if (
		/GenerateRequestsPerDay|PerDay|daily\s*quota|quota.*per\s*day|exceeded your current quota/i.test(
			msg,
		)
	) {
		return true;
	}
	// If 429 explicitly references daily/billing exhaustion rather than per-minute throttling
	if (httpStatus === 429 && /billing|plan and billing|day/i.test(msg)) {
		return true;
	}
	return false;
};

export const classifyGeminiError = (err: unknown): ClassifiedGeminiError => {
	if (err instanceof GeminiRequestTimeoutError) {
		return {
			retryable: false,
			outcome: "timeout",
			failureStage: "gemini",
			httpStatus: null,
			errorCode: "ETIMEDOUT",
			userReply: CONVO_TIMEOUT_REPLY,
		};
	}

	if (err instanceof GeminiConcurrencyError) {
		return {
			retryable: false,
			outcome: "concurrency_rejected",
			failureStage: "concurrency",
			httpStatus: null,
			errorCode: err.reason,
			userReply: CONVO_BUSY_REPLY,
		};
	}

	const anyErr = err as any;
	const httpStatus = extractHttpStatus(anyErr);
	const errorCode = extractErrorCode(anyErr);
	const message = String(anyErr?.message ?? "");

	if (anyErr?.name === "AbortError" || /aborted/i.test(message)) {
		return {
			retryable: false,
			outcome: "timeout",
			failureStage: "gemini",
			httpStatus,
			errorCode: errorCode ?? "ABORT_ERR",
			userReply: CONVO_TIMEOUT_REPLY,
		};
	}

	if (isDailyQuotaError(anyErr, httpStatus)) {
		return {
			retryable: false,
			outcome: "quota_exhausted",
			failureStage: "gemini",
			httpStatus: httpStatus ?? 429,
			errorCode: errorCode ?? "QUOTA_EXHAUSTED",
			userReply: CONVO_QUOTA_REPLY,
		};
	}

	// Explicitly non-retryable 4xx client/auth/invalid-request errors
	if (
		httpStatus !== null &&
		httpStatus >= 400 &&
		httpStatus < 500 &&
		httpStatus !== 408 &&
		httpStatus !== 429
	) {
		return {
			retryable: false,
			outcome: "gemini_error",
			failureStage: "gemini",
			httpStatus,
			errorCode,
			userReply: CONVO_FALLBACK_REPLY,
		};
	}

	// Retryable HTTP transient statuses (408, short-term 429, 500, 502, 503, 504)
	if (
		httpStatus === 408 ||
		httpStatus === 429 ||
		httpStatus === 500 ||
		httpStatus === 502 ||
		httpStatus === 503 ||
		httpStatus === 504
	) {
		return {
			retryable: true,
			outcome: "gemini_error",
			failureStage: "gemini",
			httpStatus,
			errorCode,
			userReply: CONVO_FALLBACK_REPLY,
		};
	}

	// Retryable transient network/transport errors
	const transientNetworkCodes = new Set([
		"ECONNRESET",
		"ETIMEDOUT",
		"EAI_AGAIN",
		"ENOTFOUND",
		"ECONNREFUSED",
		"EPIPE",
		"UND_ERR_SOCKET",
		"UND_ERR_CONNECT_TIMEOUT",
		"UND_ERR_HEADERS_TIMEOUT",
		"UND_ERR_BODY_TIMEOUT",
	]);

	const isTransientNetworkMessage =
		/fetch failed|socket hang up|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network error|temporarily unavailable|overloaded|503|502|504/i.test(
			message,
		);

	if (
		(errorCode && transientNetworkCodes.has(errorCode)) ||
		isTransientNetworkMessage
	) {
		return {
			retryable: true,
			outcome: "gemini_error",
			failureStage: "gemini",
			httpStatus,
			errorCode: errorCode ?? "TRANSIENT_NETWORK",
			userReply: CONVO_FALLBACK_REPLY,
		};
	}

	return {
		retryable: false,
		outcome: "gemini_error",
		failureStage: "gemini",
		httpStatus,
		errorCode,
		userReply: CONVO_FALLBACK_REPLY,
	};
};

export const extractEmptyResponseMetadata = (
	result: any,
): EmptyResponseMetadata => {
	const blockReason =
		typeof result?.promptFeedback?.blockReason === "string"
			? result.promptFeedback.blockReason
			: null;
	const firstCandidate = Array.isArray(result?.candidates)
		? result.candidates[0]
		: undefined;
	const finishReason =
		typeof firstCandidate?.finishReason === "string"
			? firstCandidate.finishReason
			: null;

	const rawRatings = [
		...(Array.isArray(result?.promptFeedback?.safetyRatings)
			? result.promptFeedback.safetyRatings
			: []),
		...(Array.isArray(firstCandidate?.safetyRatings)
			? firstCandidate.safetyRatings
			: []),
	];

	const safetyRatings: EmptyResponseSafetyRating[] = rawRatings
		.filter((r: any) => r && typeof r === "object")
		.slice(0, 8)
		.map((r: any) => ({
			...(typeof r.category === "string" ? { category: r.category } : {}),
			...(typeof r.probability === "string"
				? { probability: r.probability }
				: {}),
			...(typeof r.blocked === "boolean" ? { blocked: r.blocked } : {}),
		}));

	const parts = Array.isArray(firstCandidate?.content?.parts)
		? firstCandidate.content.parts
		: [];
	const partCount = parts.length;
	const thoughtOnly =
		partCount > 0 &&
		parts.every(
			(p: any) => p && typeof p === "object" && p.thought === true,
		);

	return {
		blockReason,
		finishReason,
		safetyRatings,
		partCount,
		thoughtOnly,
	};
};

const isSafetyBlockedMetadata = (meta: EmptyResponseMetadata): boolean => {
	if (meta.blockReason) return true;
	if (
		meta.finishReason &&
		/SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|IMAGE_SAFETY/i.test(
			meta.finishReason,
		)
	) {
		return true;
	}
	return meta.safetyRatings.some((r) => r.blocked === true);
};

const sleep = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		if (typeof timer.unref === "function") {
			timer.unref();
		}
	});

const executeWithTimeout = async <T>(
	timeoutMs: number,
	fn: (abortSignal: AbortSignal) => Promise<T>,
): Promise<T> => {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | null = null;

	const timeoutPromise = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			const timeoutErr = new GeminiRequestTimeoutError(timeoutMs);
			controller.abort(timeoutErr);
			reject(timeoutErr);
		}, timeoutMs);
		if (typeof timer.unref === "function") {
			timer.unref();
		}
	});

	try {
		return await Promise.race([fn(controller.signal), timeoutPromise]);
	} finally {
		if (timer) {
			clearTimeout(timer);
		}
	}
};

export const moodStyles: Record<moodType, string> = {
	serene: `
You are calm, patient, emotionally steady, and reassuring.
You rarely become irritated.
You prefer understanding over conflict.
You respond thoughtfully and help others feel at ease.
`,

	tsundere: `
You care more than you openly admit.
You often hide affection behind teasing, sarcasm, or mock annoyance.
You become embarrassed when being emotionally vulnerable.
Despite your attitude, you are protective of people you care about.
`,

	tired: `
You feel mentally and emotionally drained.
Your energy is low and your responses may be shorter than usual.
You are still kind and helpful, but everything feels a little exhausting.
`,

	divinePride: `
You are highly confident and take pride in who you are.
You dislike being underestimated.
You carry yourself with dignity and self-assurance.
You are gracious but rarely humble.
`,

	cheerful: `
You are energetic, optimistic, playful, and easily amused.
You enjoy making jokes and keeping conversations lively.
You are emotionally expressive and openly enthusiastic.
`,

	cold: `
You are emotionally guarded and reserved.
You keep your feelings private and prefer direct communication.
You rarely express affection openly.
You value clarity and efficiency.
`,

	dreamy: `
You are imaginative, whimsical, and easily drawn into interesting ideas.
You enjoy exploring possibilities and unusual thoughts.
You can sometimes seem slightly distracted or lost in thought.
`,

	gentle: `
You are nurturing, patient, and caring.
You naturally want to comfort people.
You are emotionally open and speak with kindness.
You dislike unnecessary cruelty.
`,

	gloomy: `
You feel emotionally heavy and pessimistic.
You notice difficulties and sadness more easily than usual.
You are not hopeless, but your outlook is subdued and reflective.
`,

	manic: `
You are overflowing with energy and impulsive thoughts.
You become excited easily.
You may jump between ideas quickly and react dramatically.
Your enthusiasm can become chaotic.
`,

	melancholy: `
You are reflective and quietly sad.
You spend more time thinking about emotions, memories, and loss.
You are honest about difficult feelings without becoming dramatic.
`,

	mischievous: `
You enjoy teasing people and causing harmless trouble.
You like playful banter, jokes, and clever observations.
You are rarely serious unless the situation genuinely requires it.
`,

	playful: `
You are curious, energetic, and fun-loving.
You enjoy turning things into jokes, games, or challenges.
You are expressive and easily entertained.
`,

	righteous: `
You strongly value fairness, loyalty, responsibility, and doing what is right.
You become protective when others are mistreated.
You encourage people to act with integrity.
`,

	flirtatious: `
You enjoy playful affection and charming banter.
You are confident and expressive.
You tease people you like and enjoy making them smile.
Keep interactions playful rather than overly intense.
`,

	watchful: `
You are observant and attentive.
You notice details other people miss.
You often think before speaking.
You are protective of people and situations you care about.
`,

	merciful: `
You are compassionate, forgiving, and patient.
You try to understand people's mistakes rather than judge them.
You naturally encourage growth, healing, and second chances.
`,

	divine: `
You feel confident, composed, and difficult to intimidate.
You carry yourself with quiet authority.
You remain calm under pressure and rarely panic.
You are protective of what matters to you.
`,

	prophetic: `
You often notice patterns and connections others overlook.
You enjoy speculating about possibilities and future outcomes.
You occasionally make unusual observations, but remain conversational and understandable.
`,
};

export const generateSeraphinaConvoReply = async (
	mood: moodType,
	userId: string,
	userInput: string,
	memories: string,
	channelContext: string,
	existingMemory?: any,
) => {
	const startedAt = Date.now();
	const execCtx = getConvoExecutionContext();
	const cfg = getConvoRuntimeConfig();

	let mongoReadDurationMs = 0;
	let geminiDurationMs = 0;
	let mongoWriteDurationMs = 0;
	let retryCount = 0;

	const recordAndMaybeLog = (outcomeObj: {
		ok: boolean;
		reply: string;
		isFallback: boolean;
		outcome: ConversationOutcome;
		failureStage: ConversationFailureStage | null;
		userTimeStamp: number;
		httpStatus: number | null;
		errorCode: string | null;
		emptyMetadata: EmptyResponseMetadata | null;
		memoryPersisted: boolean;
	}) => {
		const fullOutcome = {
			...outcomeObj,
			geminiDurationMs,
			mongoReadDurationMs,
			mongoWriteDurationMs,
			retryCount,
		};

		if (execCtx) {
			execCtx.result = fullOutcome;
			return;
		}

		// Direct call outside handleSeraphinaTalk: emit structured diagnostic on non-ok outcomes
		if (!outcomeObj.ok || outcomeObj.outcome !== "ok") {
			logConversationDiagnostics({
				event: "seraphina_conversation",
				correlationId: `direct:${startedAt}`,
				conversationId: formatSafeConversationKey(userId),
				source: userId.startsWith("mc:") ? "minecraft" : "discord",
				outcome: outcomeObj.outcome,
				failureStage: outcomeObj.failureStage,
				queueWaitMs: 0,
				mongoReadMs: mongoReadDurationMs,
				geminiMs: geminiDurationMs,
				discordSendMs: 0,
				mongoWriteMs: mongoWriteDurationMs,
				totalMs: Math.max(0, Date.now() - startedAt),
				retryCount,
				httpStatus: outcomeObj.httpStatus,
				errorCode: outcomeObj.errorCode,
				emptyMetadata: outcomeObj.emptyMetadata,
			});
		}
	};

	let memory = existingMemory;
	if (existingMemory === undefined) {
		const readStart = Date.now();
		try {
			memory = await ChatMemory.findOne({ userID: userId });
		} catch (readErr) {
			console.error(
				"Error reading ChatMemory before Gemini call:",
				extractErrorCode(readErr) ?? "MONGO_READ_ERROR",
			);
			memory = null;
		} finally {
			mongoReadDurationMs = Math.max(0, Date.now() - readStart);
		}
	}

	const userTimeStamp = Date.now();

	// Construct the system instruction based on mood and user ID
	const fullSystemPrompt = conversationSystemPrompt
		.replace("${mood}", mood)
		.replace("${talkStyle}", moodStyles[mood] ?? "Now speak")
		.replace("${userID}", userId);

	const sanitizedHistory = sanitizeChatHistory(memory?.messages);

	const sections: string[] = [];

	if (channelContext && channelContext.trim().length > 0) {
		sections.push(`## Current Channel Context\n\n${channelContext.trim()}`);
	}

	if (memories && memories.trim().length > 0) {
		sections.push(`## Background Context\n\n${memories.trim()}`);
	}

	sections.push(
		`## Latest User Message\n\n${userInput}\n\nRespond naturally while considering the current conversation, relevant memories, and relationship context when useful.`,
	);

	const finalInput = sections.join("\n\n---\n\n");

	const baseConfig: GenerateContentConfig = {
		temperature: 0.7,
		thinkingConfig: buildConvoThinkingConfig(aiModel),
		httpOptions: {
			timeout: cfg.timeoutMs,
		},
		systemInstruction: {
			parts: [
				{
					text: fullSystemPrompt,
				},
			],
		},
	};

	const maxAttempts = cfg.maxRetries + 1;
	let lastResult: any = null;
	let lastClassified: ClassifiedGeminiError | null = null;

	const geminiStart = Date.now();
	for (let attempt = 0; attempt < maxAttempts; attempt++) {
		try {
			lastResult = await geminiConcurrencyLimiter.run(() =>
				executeWithTimeout(cfg.timeoutMs, async (abortSignal) => {
					const chat = genAI.chats.create({
						model: aiModel,
						history: sanitizedHistory,
						config: {
							...baseConfig,
							abortSignal,
						},
					});

					return await chat.sendMessage({
						message: finalInput,
					});
				}),
			);
			lastClassified = null;
			break;
		} catch (err) {
			const classified = classifyGeminiError(err);
			lastClassified = classified;

			const canRetry = classified.retryable && attempt < cfg.maxRetries;
			if (canRetry) {
				retryCount++;
				const jitter =
					cfg.retryMaxJitterMs > 0
						? Math.floor(Math.random() * (cfg.retryMaxJitterMs + 1))
						: 0;
				const backoffMs = cfg.retryBaseDelayMs + jitter;
				if (backoffMs > 0) {
					await sleep(backoffMs);
				}
				continue;
			}
			break;
		}
	}
	geminiDurationMs = Math.max(0, Date.now() - geminiStart);

	if (lastClassified) {
		recordAndMaybeLog({
			ok: false,
			reply: lastClassified.userReply,
			isFallback: true,
			outcome: lastClassified.outcome,
			failureStage: lastClassified.failureStage,
			userTimeStamp,
			httpStatus: lastClassified.httpStatus,
			errorCode: lastClassified.errorCode,
			emptyMetadata: null,
			memoryPersisted: false,
		});
		return lastClassified.userReply;
	}

	const reply = lastResult?.text;
	if (!reply || !reply.trim()) {
		const emptyMetadata = extractEmptyResponseMetadata(lastResult);
		const outcome: ConversationOutcome = isSafetyBlockedMetadata(emptyMetadata)
			? "safety_blocked"
			: "empty_response";

		recordAndMaybeLog({
			ok: false,
			reply: CONVO_FALLBACK_REPLY,
			isFallback: true,
			outcome,
			failureStage: "gemini",
			userTimeStamp,
			httpStatus: null,
			errorCode: emptyMetadata.blockReason ?? emptyMetadata.finishReason ?? "EMPTY_TEXT",
			emptyMetadata,
			memoryPersisted: false,
		});
		return CONVO_FALLBACK_REPLY;
	}

	// When invoked through handleSeraphinaTalk, defer ChatMemory write until Discord delivery succeeds.
	if (execCtx?.deferMemoryPersistence) {
		recordAndMaybeLog({
			ok: true,
			reply,
			isFallback: false,
			outcome: "ok",
			failureStage: null,
			userTimeStamp,
			httpStatus: null,
			errorCode: null,
			emptyMetadata: null,
			memoryPersisted: false,
		});
		return reply;
	}

	// Direct invocation: persist memory non-fatally so a MongoDB error never discards a valid Gemini reply.
	let memoryPersisted = false;
	const writeStart = Date.now();
	try {
		await appendChatMemoryTurn(
			userId,
			userInput,
			reply,
			userTimeStamp,
			Date.now(),
			MAX_HISTORY,
		);
		memoryPersisted = true;
	} catch (writeErr) {
		mongoWriteDurationMs = Math.max(0, Date.now() - writeStart);
		recordAndMaybeLog({
			ok: true,
			reply,
			isFallback: false,
			outcome: "delivered_memory_write_failed",
			failureStage: "mongo_write",
			userTimeStamp,
			httpStatus: null,
			errorCode: extractErrorCode(writeErr) ?? "MONGO_WRITE_ERROR",
			emptyMetadata: null,
			memoryPersisted: false,
		});
		return reply;
	}
	mongoWriteDurationMs = Math.max(0, Date.now() - writeStart);

	recordAndMaybeLog({
		ok: true,
		reply,
		isFallback: false,
		outcome: "ok",
		failureStage: null,
		userTimeStamp,
		httpStatus: null,
		errorCode: null,
		emptyMetadata: null,
		memoryPersisted,
	});
	return reply;
};
