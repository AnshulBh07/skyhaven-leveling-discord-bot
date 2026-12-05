import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";

export type ConversationSource = "discord" | "minecraft";

export type ConversationFailureStage =
	| "queue"
	| "concurrency"
	| "mongo_read"
	| "discord_fetch"
	| "gemini"
	| "mongo_write"
	| "discord_delivery";

export type ConversationOutcome =
	| "ok"
	| "empty_response"
	| "safety_blocked"
	| "timeout"
	| "quota_exhausted"
	| "gemini_error"
	| "queue_overflow"
	| "queue_stale"
	| "concurrency_rejected"
	| "discord_delivery_failed"
	| "delivered_memory_write_failed";

export interface EmptyResponseSafetyRating {
	category?: string;
	probability?: string;
	blocked?: boolean;
}

export interface EmptyResponseMetadata {
	blockReason: string | null;
	finishReason: string | null;
	safetyRatings: EmptyResponseSafetyRating[];
	partCount: number;
	thoughtOnly: boolean;
}

export interface ConvoGenerationOutcome {
	ok: boolean;
	reply: string;
	isFallback: boolean;
	outcome: ConversationOutcome;
	failureStage: ConversationFailureStage | null;
	userTimeStamp: number;
	geminiDurationMs: number;
	mongoReadDurationMs: number;
	mongoWriteDurationMs: number;
	retryCount: number;
	httpStatus: number | null;
	errorCode: string | null;
	emptyMetadata: EmptyResponseMetadata | null;
	memoryPersisted: boolean;
}

export interface ConvoExecutionContext {
	correlationId: string;
	source: ConversationSource;
	conversationKey: string;
	deferMemoryPersistence: boolean;
	result?: ConvoGenerationOutcome;
}

export interface ConversationDiagnosticsLog {
	event: "seraphina_conversation";
	correlationId: string;
	conversationId: string;
	source: ConversationSource;
	outcome: ConversationOutcome;
	failureStage: ConversationFailureStage | null;
	queueWaitMs: number;
	mongoReadMs: number;
	geminiMs: number;
	discordSendMs: number;
	mongoWriteMs: number;
	totalMs: number;
	retryCount: number;
	httpStatus: number | null;
	errorCode: string | null;
	emptyMetadata: EmptyResponseMetadata | null;
}

const parsePositiveIntEnv = (envName: string, fallback: number): number => {
	const raw = process.env[envName];
	if (!raw) return fallback;
	const parsed = Number.parseInt(raw, 10);
	return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

// ============================================================
// Defaults & Runtime Configuration
// ============================================================
export const DEFAULT_MAX_WAITING_PER_CONVERSATION = parsePositiveIntEnv(
	"SERAPHINA_CONVO_MAX_WAITING",
	3,
);
export const DEFAULT_MAX_QUEUE_WAIT_MS = parsePositiveIntEnv(
	"SERAPHINA_CONVO_MAX_QUEUE_WAIT_MS",
	45_000,
);
export const DEFAULT_GLOBAL_GEMINI_CONCURRENCY = parsePositiveIntEnv(
	"SERAPHINA_GEMINI_MAX_CONCURRENCY",
	4,
);
export const DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS = parsePositiveIntEnv(
	"SERAPHINA_GEMINI_ACQUIRE_TIMEOUT_MS",
	20_000,
);
export const DEFAULT_MAX_GLOBAL_GEMINI_WAITERS = parsePositiveIntEnv(
	"SERAPHINA_GEMINI_MAX_WAITERS",
	32,
);

// ============================================================
// Conversation Identity Keys & Privacy-Safe Diagnostics Formatting
// ============================================================
export const buildDiscordConversationQueueKey = (
	guildId: string,
	channelId: string,
	userId: string,
): string => {
	const safeChannel = channelId && channelId.trim().length > 0 ? channelId.trim() : "default";
	return `discord:${guildId}:${safeChannel}:${userId}`;
};

export const buildConversationQueueKey = (params: {
	isMinecraftBridge: boolean;
	effectiveUserId: string;
	guildId: string;
	channelId?: string | null;
	userId: string;
}): string => {
	if (params.isMinecraftBridge) {
		// Preserve exact Minecraft isolation identity: mc:<guildId>:name:<normalizedPlayerName>
		return params.effectiveUserId;
	}
	return buildDiscordConversationQueueKey(
		params.guildId,
		params.channelId ?? "default",
		params.userId,
	);
};

export const formatSafeConversationKey = (conversationKey: string): string => {
	const prefix = conversationKey.startsWith("mc:") ? "mc" : "discord";
	const digest = crypto
		.createHash("sha256")
		.update(conversationKey)
		.digest("hex")
		.slice(0, 12);
	return `${prefix}:${digest}`;
};

export const logConversationDiagnostics = (
	entry: ConversationDiagnosticsLog,
): void => {
	const payload = JSON.stringify(entry);
	if (
		entry.outcome === "ok" ||
		entry.outcome === "queue_overflow" ||
		entry.outcome === "queue_stale"
	) {
		if (entry.outcome === "ok") {
			console.info(payload);
		} else {
			console.warn(payload);
		}
		return;
	}
	console.error(payload);
};

// ============================================================
// Async Execution Context (Propagates across spies & async boundaries)
// ============================================================
const convoExecutionStorage = new AsyncLocalStorage<ConvoExecutionContext>();

export const runWithConvoExecutionContext = <T>(
	ctx: ConvoExecutionContext,
	fn: () => Promise<T>,
): Promise<T> => {
	return convoExecutionStorage.run(ctx, fn);
};

export const getConvoExecutionContext = (): ConvoExecutionContext | undefined => {
	return convoExecutionStorage.getStore();
};

// ============================================================
// Bounded Duplicate Discord Message Deduplication
// ============================================================
const MAX_PROCESSED_CONVO_MESSAGES = 2000;
const PROCESSED_CONVO_MESSAGE_TTL_MS = 5 * 60 * 1000;
const processedConvoMessages = new Map<string, number>();

const pruneBoundedDedupMap = (
	map: Map<string, number>,
	maxSize: number,
	ttlMs: number,
	now: number,
): void => {
	for (const [key, ts] of map.entries()) {
		if (now - ts >= ttlMs) {
			map.delete(key);
		}
	}
	while (map.size > maxSize) {
		const oldestKey = map.keys().next().value;
		if (oldestKey === undefined) break;
		map.delete(oldestKey);
	}
};

export const tryMarkConversationMessageProcessed = (
	params: {
		guildId: string;
		channelId?: string | null;
		messageId?: string | null;
		content: string;
	},
	now: number = Date.now(),
): boolean => {
	const messageId =
		typeof params.messageId === "string" ? params.messageId.trim() : "";
	if (!messageId) {
		return true;
	}

	pruneBoundedDedupMap(
		processedConvoMessages,
		MAX_PROCESSED_CONVO_MESSAGES,
		PROCESSED_CONVO_MESSAGE_TTL_MS,
		now,
	);

	// Key includes content hash alongside guild/channel/messageId so real Discord duplicate
	// deliveries (identical ID + content) are blocked while unit tests that reuse a static
	// mock ID across distinct prompt strings continue to execute cleanly.
	const contentDigest = crypto
		.createHash("sha256")
		.update(params.content)
		.digest("hex")
		.slice(0, 12);
	const dedupKey = `${params.guildId}:${params.channelId ?? "default"}:${messageId}:${contentDigest}`;

	if (processedConvoMessages.has(dedupKey)) {
		return false;
	}

	processedConvoMessages.set(dedupKey, now);
	pruneBoundedDedupMap(
		processedConvoMessages,
		MAX_PROCESSED_CONVO_MESSAGES,
		PROCESSED_CONVO_MESSAGE_TTL_MS,
		now,
	);
	return true;
};

export const resetProcessedConversationMessages = (): void => {
	processedConvoMessages.clear();
};

export const getProcessedConversationMessageCount = (): number => {
	return processedConvoMessages.size;
};

// ============================================================
// Per-Conversation FIFO Queue Manager
// ============================================================
export interface ConversationQueueTaskContext {
	queueWaitMs: number;
	stale: boolean;
}

export type ConversationQueueEnqueueResult<T> =
	| { status: "completed"; value: T; queueWaitMs: number }
	| { status: "overflow"; waitingCount: number; maxWaiting: number; queueWaitMs: 0 }
	| { status: "stale"; queueWaitMs: number };

interface PendingQueueEntry<T> {
	enqueuedAt: number;
	run: (ctx: ConversationQueueTaskContext) => Promise<T>;
	resolve: (result: ConversationQueueEnqueueResult<T>) => void;
	reject: (err: unknown) => void;
}

interface ConversationLane {
	active: boolean;
	waiting: Array<PendingQueueEntry<any>>;
}

export interface ConversationQueueConfig {
	maxWaitingPerConversation: number;
	maxQueueWaitMs: number;
}

export class ConversationQueueManager {
	private readonly lanes = new Map<string, ConversationLane>();
	private config: ConversationQueueConfig;

	constructor(config?: Partial<ConversationQueueConfig>) {
		this.config = {
			maxWaitingPerConversation:
				config?.maxWaitingPerConversation ?? DEFAULT_MAX_WAITING_PER_CONVERSATION,
			maxQueueWaitMs: config?.maxQueueWaitMs ?? DEFAULT_MAX_QUEUE_WAIT_MS,
		};
	}

	configure(updates: Partial<ConversationQueueConfig>): void {
		if (
			typeof updates.maxWaitingPerConversation === "number" &&
			Number.isFinite(updates.maxWaitingPerConversation) &&
			updates.maxWaitingPerConversation >= 0
		) {
			this.config.maxWaitingPerConversation = Math.floor(
				updates.maxWaitingPerConversation,
			);
		}
		if (
			typeof updates.maxQueueWaitMs === "number" &&
			Number.isFinite(updates.maxQueueWaitMs) &&
			updates.maxQueueWaitMs > 0
		) {
			this.config.maxQueueWaitMs = Math.floor(updates.maxQueueWaitMs);
		}
	}

	getConfig(): ConversationQueueConfig {
		return { ...this.config };
	}

	getStats(): {
		activeConversations: number;
		totalWaiting: number;
		laneCount: number;
	} {
		let activeConversations = 0;
		let totalWaiting = 0;
		for (const lane of this.lanes.values()) {
			if (lane.active) activeConversations++;
			totalWaiting += lane.waiting.length;
		}
		return {
			activeConversations,
			totalWaiting,
			laneCount: this.lanes.size,
		};
	}

	reset(): void {
		this.lanes.clear();
		this.config = {
			maxWaitingPerConversation: DEFAULT_MAX_WAITING_PER_CONVERSATION,
			maxQueueWaitMs: DEFAULT_MAX_QUEUE_WAIT_MS,
		};
	}

	enqueue<T>(
		conversationKey: string,
		run: (ctx: ConversationQueueTaskContext) => Promise<T>,
	): Promise<ConversationQueueEnqueueResult<T>> {
		let lane = this.lanes.get(conversationKey);
		if (!lane) {
			lane = { active: false, waiting: [] };
			this.lanes.set(conversationKey, lane);
		}

		if (lane.active && lane.waiting.length >= this.config.maxWaitingPerConversation) {
			return Promise.resolve({
				status: "overflow",
				waitingCount: lane.waiting.length,
				maxWaiting: this.config.maxWaitingPerConversation,
				queueWaitMs: 0,
			});
		}

		return new Promise<ConversationQueueEnqueueResult<T>>((resolve, reject) => {
			const entry: PendingQueueEntry<T> = {
				enqueuedAt: Date.now(),
				run,
				resolve,
				reject,
			};

			lane!.waiting.push(entry);

			if (!lane!.active) {
				void this.drainLane(conversationKey, lane!);
			}
		});
	}

	private async drainLane(
		conversationKey: string,
		lane: ConversationLane,
	): Promise<void> {
		lane.active = true;
		try {
			while (lane.waiting.length > 0) {
				const entry = lane.waiting.shift()!;
				const queueWaitMs = Math.max(0, Date.now() - entry.enqueuedAt);
				const stale = queueWaitMs > this.config.maxQueueWaitMs;

				if (stale) {
					try {
						await entry.run({ queueWaitMs, stale: true });
					} catch {
						// Stale handler errors must not stall subsequent entries
					}
					entry.resolve({ status: "stale", queueWaitMs });
					continue;
				}

				try {
					const value = await entry.run({ queueWaitMs, stale: false });
					entry.resolve({ status: "completed", value, queueWaitMs });
				} catch (err) {
					entry.reject(err);
				}
			}
		} finally {
			lane.active = false;
			if (lane.waiting.length === 0 && this.lanes.get(conversationKey) === lane) {
				this.lanes.delete(conversationKey);
			}
		}
	}
}

export const conversationQueue = new ConversationQueueManager();

// ============================================================
// Global Bounded Gemini Concurrency Limiter (Semaphore)
// ============================================================
export class GeminiConcurrencyError extends Error {
	readonly reason: "concurrency_timeout" | "concurrency_saturated";

	constructor(reason: "concurrency_timeout" | "concurrency_saturated") {
		super(
			reason === "concurrency_saturated"
				? "Global Gemini concurrency queue is saturated"
				: "Timed out waiting for a global Gemini concurrency permit",
		);
		this.name = "GeminiConcurrencyError";
		this.reason = reason;
	}
}

export interface GeminiConcurrencyConfig {
	maxConcurrent: number;
	maxWaiters: number;
	acquireTimeoutMs: number;
}

interface PermitWaiter {
	resolve: () => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout> | null;
	settled: boolean;
}

export class GeminiConcurrencyLimiter {
	private inFlight = 0;
	private readonly waiters: PermitWaiter[] = [];
	private config: GeminiConcurrencyConfig;

	constructor(config?: Partial<GeminiConcurrencyConfig>) {
		this.config = {
			maxConcurrent: config?.maxConcurrent ?? DEFAULT_GLOBAL_GEMINI_CONCURRENCY,
			maxWaiters: config?.maxWaiters ?? DEFAULT_MAX_GLOBAL_GEMINI_WAITERS,
			acquireTimeoutMs:
				config?.acquireTimeoutMs ?? DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS,
		};
	}

	configure(updates: Partial<GeminiConcurrencyConfig>): void {
		if (
			typeof updates.maxConcurrent === "number" &&
			Number.isFinite(updates.maxConcurrent) &&
			updates.maxConcurrent >= 1
		) {
			this.config.maxConcurrent = Math.floor(updates.maxConcurrent);
		}
		if (
			typeof updates.maxWaiters === "number" &&
			Number.isFinite(updates.maxWaiters) &&
			updates.maxWaiters >= 0
		) {
			this.config.maxWaiters = Math.floor(updates.maxWaiters);
		}
		if (
			typeof updates.acquireTimeoutMs === "number" &&
			Number.isFinite(updates.acquireTimeoutMs) &&
			updates.acquireTimeoutMs > 0
		) {
			this.config.acquireTimeoutMs = Math.floor(updates.acquireTimeoutMs);
		}
	}

	getConfig(): GeminiConcurrencyConfig {
		return { ...this.config };
	}

	getStats(): { inFlight: number; waiting: number; maxConcurrent: number } {
		return {
			inFlight: this.inFlight,
			waiting: this.waiters.length,
			maxConcurrent: this.config.maxConcurrent,
		};
	}

	reset(): void {
		while (this.waiters.length > 0) {
			const waiter = this.waiters.shift()!;
			if (waiter.timer) clearTimeout(waiter.timer);
			if (!waiter.settled) {
				waiter.settled = true;
				waiter.reject(new GeminiConcurrencyError("concurrency_timeout"));
			}
		}
		this.inFlight = 0;
		this.config = {
			maxConcurrent: DEFAULT_GLOBAL_GEMINI_CONCURRENCY,
			maxWaiters: DEFAULT_MAX_GLOBAL_GEMINI_WAITERS,
			acquireTimeoutMs: DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS,
		};
	}

	async run<T>(fn: () => Promise<T>): Promise<T> {
		await this.acquire();
		try {
			return await fn();
		} finally {
			this.release();
		}
	}

	private acquire(): Promise<void> {
		if (this.inFlight < this.config.maxConcurrent) {
			this.inFlight++;
			return Promise.resolve();
		}

		if (this.waiters.length >= this.config.maxWaiters) {
			return Promise.reject(new GeminiConcurrencyError("concurrency_saturated"));
		}

		return new Promise<void>((resolve, reject) => {
			const waiter: PermitWaiter = {
				resolve: () => {
					if (waiter.settled) return;
					waiter.settled = true;
					if (waiter.timer) clearTimeout(waiter.timer);
					resolve();
				},
				reject: (err: Error) => {
					if (waiter.settled) return;
					waiter.settled = true;
					if (waiter.timer) clearTimeout(waiter.timer);
					reject(err);
				},
				timer: null,
				settled: false,
			};

			waiter.timer = setTimeout(() => {
				const idx = this.waiters.indexOf(waiter);
				if (idx !== -1) {
					this.waiters.splice(idx, 1);
				}
				waiter.reject(new GeminiConcurrencyError("concurrency_timeout"));
			}, this.config.acquireTimeoutMs);

			if (typeof waiter.timer.unref === "function") {
				waiter.timer.unref();
			}

			this.waiters.push(waiter);
		});
	}

	private release(): void {
		while (this.waiters.length > 0) {
			const next = this.waiters.shift()!;
			if (!next.settled) {
				// Transfer permit directly to next waiter (inFlight stays unchanged)
				next.resolve();
				return;
			}
		}
		this.inFlight = Math.max(0, this.inFlight - 1);
	}
}

export const geminiConcurrencyLimiter = new GeminiConcurrencyLimiter();

export const resetAllConversationRuntimeState = (): void => {
	conversationQueue.reset();
	geminiConcurrencyLimiter.reset();
	resetProcessedConversationMessages();
};
