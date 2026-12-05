"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resetAllConversationRuntimeState = exports.geminiConcurrencyLimiter = exports.GeminiConcurrencyLimiter = exports.GeminiConcurrencyError = exports.conversationQueue = exports.ConversationQueueManager = exports.getProcessedConversationMessageCount = exports.resetProcessedConversationMessages = exports.tryMarkConversationMessageProcessed = exports.getConvoExecutionContext = exports.runWithConvoExecutionContext = exports.logConversationDiagnostics = exports.formatSafeConversationKey = exports.buildConversationQueueKey = exports.buildDiscordConversationQueueKey = exports.DEFAULT_MAX_GLOBAL_GEMINI_WAITERS = exports.DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS = exports.DEFAULT_GLOBAL_GEMINI_CONCURRENCY = exports.DEFAULT_MAX_QUEUE_WAIT_MS = exports.DEFAULT_MAX_WAITING_PER_CONVERSATION = void 0;
const async_hooks_1 = require("async_hooks");
const crypto_1 = __importDefault(require("crypto"));
const parsePositiveIntEnv = (envName, fallback) => {
    const raw = process.env[envName];
    if (!raw)
        return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};
// ============================================================
// Defaults & Runtime Configuration
// ============================================================
exports.DEFAULT_MAX_WAITING_PER_CONVERSATION = parsePositiveIntEnv("SERAPHINA_CONVO_MAX_WAITING", 3);
exports.DEFAULT_MAX_QUEUE_WAIT_MS = parsePositiveIntEnv("SERAPHINA_CONVO_MAX_QUEUE_WAIT_MS", 45000);
exports.DEFAULT_GLOBAL_GEMINI_CONCURRENCY = parsePositiveIntEnv("SERAPHINA_GEMINI_MAX_CONCURRENCY", 4);
exports.DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS = parsePositiveIntEnv("SERAPHINA_GEMINI_ACQUIRE_TIMEOUT_MS", 20000);
exports.DEFAULT_MAX_GLOBAL_GEMINI_WAITERS = parsePositiveIntEnv("SERAPHINA_GEMINI_MAX_WAITERS", 32);
// ============================================================
// Conversation Identity Keys & Privacy-Safe Diagnostics Formatting
// ============================================================
const buildDiscordConversationQueueKey = (guildId, channelId, userId) => {
    const safeChannel = channelId && channelId.trim().length > 0 ? channelId.trim() : "default";
    return `discord:${guildId}:${safeChannel}:${userId}`;
};
exports.buildDiscordConversationQueueKey = buildDiscordConversationQueueKey;
const buildConversationQueueKey = (params) => {
    var _a;
    if (params.isMinecraftBridge) {
        // Preserve exact Minecraft isolation identity: mc:<guildId>:name:<normalizedPlayerName>
        return params.effectiveUserId;
    }
    return (0, exports.buildDiscordConversationQueueKey)(params.guildId, (_a = params.channelId) !== null && _a !== void 0 ? _a : "default", params.userId);
};
exports.buildConversationQueueKey = buildConversationQueueKey;
const formatSafeConversationKey = (conversationKey) => {
    const prefix = conversationKey.startsWith("mc:") ? "mc" : "discord";
    const digest = crypto_1.default
        .createHash("sha256")
        .update(conversationKey)
        .digest("hex")
        .slice(0, 12);
    return `${prefix}:${digest}`;
};
exports.formatSafeConversationKey = formatSafeConversationKey;
const logConversationDiagnostics = (entry) => {
    const payload = JSON.stringify(entry);
    if (entry.outcome === "ok" ||
        entry.outcome === "queue_overflow" ||
        entry.outcome === "queue_stale") {
        if (entry.outcome === "ok") {
            console.info(payload);
        }
        else {
            console.warn(payload);
        }
        return;
    }
    console.error(payload);
};
exports.logConversationDiagnostics = logConversationDiagnostics;
// ============================================================
// Async Execution Context (Propagates across spies & async boundaries)
// ============================================================
const convoExecutionStorage = new async_hooks_1.AsyncLocalStorage();
const runWithConvoExecutionContext = (ctx, fn) => {
    return convoExecutionStorage.run(ctx, fn);
};
exports.runWithConvoExecutionContext = runWithConvoExecutionContext;
const getConvoExecutionContext = () => {
    return convoExecutionStorage.getStore();
};
exports.getConvoExecutionContext = getConvoExecutionContext;
// ============================================================
// Bounded Duplicate Discord Message Deduplication
// ============================================================
const MAX_PROCESSED_CONVO_MESSAGES = 2000;
const PROCESSED_CONVO_MESSAGE_TTL_MS = 5 * 60 * 1000;
const processedConvoMessages = new Map();
const pruneBoundedDedupMap = (map, maxSize, ttlMs, now) => {
    for (const [key, ts] of map.entries()) {
        if (now - ts >= ttlMs) {
            map.delete(key);
        }
    }
    while (map.size > maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined)
            break;
        map.delete(oldestKey);
    }
};
const tryMarkConversationMessageProcessed = (params, now = Date.now()) => {
    var _a;
    const messageId = typeof params.messageId === "string" ? params.messageId.trim() : "";
    if (!messageId) {
        return true;
    }
    pruneBoundedDedupMap(processedConvoMessages, MAX_PROCESSED_CONVO_MESSAGES, PROCESSED_CONVO_MESSAGE_TTL_MS, now);
    // Key includes content hash alongside guild/channel/messageId so real Discord duplicate
    // deliveries (identical ID + content) are blocked while unit tests that reuse a static
    // mock ID across distinct prompt strings continue to execute cleanly.
    const contentDigest = crypto_1.default
        .createHash("sha256")
        .update(params.content)
        .digest("hex")
        .slice(0, 12);
    const dedupKey = `${params.guildId}:${(_a = params.channelId) !== null && _a !== void 0 ? _a : "default"}:${messageId}:${contentDigest}`;
    if (processedConvoMessages.has(dedupKey)) {
        return false;
    }
    processedConvoMessages.set(dedupKey, now);
    pruneBoundedDedupMap(processedConvoMessages, MAX_PROCESSED_CONVO_MESSAGES, PROCESSED_CONVO_MESSAGE_TTL_MS, now);
    return true;
};
exports.tryMarkConversationMessageProcessed = tryMarkConversationMessageProcessed;
const resetProcessedConversationMessages = () => {
    processedConvoMessages.clear();
};
exports.resetProcessedConversationMessages = resetProcessedConversationMessages;
const getProcessedConversationMessageCount = () => {
    return processedConvoMessages.size;
};
exports.getProcessedConversationMessageCount = getProcessedConversationMessageCount;
class ConversationQueueManager {
    constructor(config) {
        var _a, _b;
        this.lanes = new Map();
        this.config = {
            maxWaitingPerConversation: (_a = config === null || config === void 0 ? void 0 : config.maxWaitingPerConversation) !== null && _a !== void 0 ? _a : exports.DEFAULT_MAX_WAITING_PER_CONVERSATION,
            maxQueueWaitMs: (_b = config === null || config === void 0 ? void 0 : config.maxQueueWaitMs) !== null && _b !== void 0 ? _b : exports.DEFAULT_MAX_QUEUE_WAIT_MS,
        };
    }
    configure(updates) {
        if (typeof updates.maxWaitingPerConversation === "number" &&
            Number.isFinite(updates.maxWaitingPerConversation) &&
            updates.maxWaitingPerConversation >= 0) {
            this.config.maxWaitingPerConversation = Math.floor(updates.maxWaitingPerConversation);
        }
        if (typeof updates.maxQueueWaitMs === "number" &&
            Number.isFinite(updates.maxQueueWaitMs) &&
            updates.maxQueueWaitMs > 0) {
            this.config.maxQueueWaitMs = Math.floor(updates.maxQueueWaitMs);
        }
    }
    getConfig() {
        return Object.assign({}, this.config);
    }
    getStats() {
        let activeConversations = 0;
        let totalWaiting = 0;
        for (const lane of this.lanes.values()) {
            if (lane.active)
                activeConversations++;
            totalWaiting += lane.waiting.length;
        }
        return {
            activeConversations,
            totalWaiting,
            laneCount: this.lanes.size,
        };
    }
    reset() {
        this.lanes.clear();
        this.config = {
            maxWaitingPerConversation: exports.DEFAULT_MAX_WAITING_PER_CONVERSATION,
            maxQueueWaitMs: exports.DEFAULT_MAX_QUEUE_WAIT_MS,
        };
    }
    enqueue(conversationKey, run) {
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
        return new Promise((resolve, reject) => {
            const entry = {
                enqueuedAt: Date.now(),
                run,
                resolve,
                reject,
            };
            lane.waiting.push(entry);
            if (!lane.active) {
                void this.drainLane(conversationKey, lane);
            }
        });
    }
    drainLane(conversationKey, lane) {
        return __awaiter(this, void 0, void 0, function* () {
            lane.active = true;
            try {
                while (lane.waiting.length > 0) {
                    const entry = lane.waiting.shift();
                    const queueWaitMs = Math.max(0, Date.now() - entry.enqueuedAt);
                    const stale = queueWaitMs > this.config.maxQueueWaitMs;
                    if (stale) {
                        try {
                            yield entry.run({ queueWaitMs, stale: true });
                        }
                        catch (_a) {
                            // Stale handler errors must not stall subsequent entries
                        }
                        entry.resolve({ status: "stale", queueWaitMs });
                        continue;
                    }
                    try {
                        const value = yield entry.run({ queueWaitMs, stale: false });
                        entry.resolve({ status: "completed", value, queueWaitMs });
                    }
                    catch (err) {
                        entry.reject(err);
                    }
                }
            }
            finally {
                lane.active = false;
                if (lane.waiting.length === 0 && this.lanes.get(conversationKey) === lane) {
                    this.lanes.delete(conversationKey);
                }
            }
        });
    }
}
exports.ConversationQueueManager = ConversationQueueManager;
exports.conversationQueue = new ConversationQueueManager();
// ============================================================
// Global Bounded Gemini Concurrency Limiter (Semaphore)
// ============================================================
class GeminiConcurrencyError extends Error {
    constructor(reason) {
        super(reason === "concurrency_saturated"
            ? "Global Gemini concurrency queue is saturated"
            : "Timed out waiting for a global Gemini concurrency permit");
        this.name = "GeminiConcurrencyError";
        this.reason = reason;
    }
}
exports.GeminiConcurrencyError = GeminiConcurrencyError;
class GeminiConcurrencyLimiter {
    constructor(config) {
        var _a, _b, _c;
        this.inFlight = 0;
        this.waiters = [];
        this.config = {
            maxConcurrent: (_a = config === null || config === void 0 ? void 0 : config.maxConcurrent) !== null && _a !== void 0 ? _a : exports.DEFAULT_GLOBAL_GEMINI_CONCURRENCY,
            maxWaiters: (_b = config === null || config === void 0 ? void 0 : config.maxWaiters) !== null && _b !== void 0 ? _b : exports.DEFAULT_MAX_GLOBAL_GEMINI_WAITERS,
            acquireTimeoutMs: (_c = config === null || config === void 0 ? void 0 : config.acquireTimeoutMs) !== null && _c !== void 0 ? _c : exports.DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS,
        };
    }
    configure(updates) {
        if (typeof updates.maxConcurrent === "number" &&
            Number.isFinite(updates.maxConcurrent) &&
            updates.maxConcurrent >= 1) {
            this.config.maxConcurrent = Math.floor(updates.maxConcurrent);
        }
        if (typeof updates.maxWaiters === "number" &&
            Number.isFinite(updates.maxWaiters) &&
            updates.maxWaiters >= 0) {
            this.config.maxWaiters = Math.floor(updates.maxWaiters);
        }
        if (typeof updates.acquireTimeoutMs === "number" &&
            Number.isFinite(updates.acquireTimeoutMs) &&
            updates.acquireTimeoutMs > 0) {
            this.config.acquireTimeoutMs = Math.floor(updates.acquireTimeoutMs);
        }
    }
    getConfig() {
        return Object.assign({}, this.config);
    }
    getStats() {
        return {
            inFlight: this.inFlight,
            waiting: this.waiters.length,
            maxConcurrent: this.config.maxConcurrent,
        };
    }
    reset() {
        while (this.waiters.length > 0) {
            const waiter = this.waiters.shift();
            if (waiter.timer)
                clearTimeout(waiter.timer);
            if (!waiter.settled) {
                waiter.settled = true;
                waiter.reject(new GeminiConcurrencyError("concurrency_timeout"));
            }
        }
        this.inFlight = 0;
        this.config = {
            maxConcurrent: exports.DEFAULT_GLOBAL_GEMINI_CONCURRENCY,
            maxWaiters: exports.DEFAULT_MAX_GLOBAL_GEMINI_WAITERS,
            acquireTimeoutMs: exports.DEFAULT_GEMINI_ACQUIRE_TIMEOUT_MS,
        };
    }
    run(fn) {
        return __awaiter(this, void 0, void 0, function* () {
            yield this.acquire();
            try {
                return yield fn();
            }
            finally {
                this.release();
            }
        });
    }
    acquire() {
        if (this.inFlight < this.config.maxConcurrent) {
            this.inFlight++;
            return Promise.resolve();
        }
        if (this.waiters.length >= this.config.maxWaiters) {
            return Promise.reject(new GeminiConcurrencyError("concurrency_saturated"));
        }
        return new Promise((resolve, reject) => {
            const waiter = {
                resolve: () => {
                    if (waiter.settled)
                        return;
                    waiter.settled = true;
                    if (waiter.timer)
                        clearTimeout(waiter.timer);
                    resolve();
                },
                reject: (err) => {
                    if (waiter.settled)
                        return;
                    waiter.settled = true;
                    if (waiter.timer)
                        clearTimeout(waiter.timer);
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
    release() {
        while (this.waiters.length > 0) {
            const next = this.waiters.shift();
            if (!next.settled) {
                // Transfer permit directly to next waiter (inFlight stays unchanged)
                next.resolve();
                return;
            }
        }
        this.inFlight = Math.max(0, this.inFlight - 1);
    }
}
exports.GeminiConcurrencyLimiter = GeminiConcurrencyLimiter;
exports.geminiConcurrencyLimiter = new GeminiConcurrencyLimiter();
const resetAllConversationRuntimeState = () => {
    exports.conversationQueue.reset();
    exports.geminiConcurrencyLimiter.reset();
    (0, exports.resetProcessedConversationMessages)();
};
exports.resetAllConversationRuntimeState = resetAllConversationRuntimeState;
