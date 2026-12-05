"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
const assert_1 = __importDefault(require("assert"));
const discord_js_1 = require("discord.js");
const cognitionQueue_1 = require("../cognition/queues.ts/cognitionQueue");
const handleSeraphinaTalk_1 = __importStar(require("../events/messageCreate/handleSeraphinaTalk"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const configCache_1 = require("../utils/configCache");
const conversationQueue_1 = require("../utils/conversationQueue");
const generateSeraphinaConvoReply_1 = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const translateMinecraftMessage_1 = require("../utils/LLMUtils/translateMinecraftMessage");
const GUILD_ID = "940123225831120999";
const CHANNEL_A = "111111111111111901";
const CHANNEL_B = "111111111111111902";
const MC_CHANNEL = "111111111111111903";
const WEBHOOK_ID = "333333333333333901";
const BOT_ID = "777777777777777901";
const USER_A = "888888888888888901";
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const createDeferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
};
const makeFakeMessage = (opts) => {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
    const guildId = (_a = opts.guildId) !== null && _a !== void 0 ? _a : GUILD_ID;
    const channelId = (_b = opts.channelId) !== null && _b !== void 0 ? _b : CHANNEL_A;
    const recentMap = new Map();
    for (const m of [...((_c = opts.recentMessages) !== null && _c !== void 0 ? _c : [])].reverse()) {
        recentMap.set(m.id, m);
    }
    return {
        id: opts.id,
        guildId,
        guild: { id: guildId },
        channelId,
        content: opts.content,
        webhookId: (_d = opts.webhookId) !== null && _d !== void 0 ? _d : null,
        author: {
            id: (_e = opts.authorId) !== null && _e !== void 0 ? _e : USER_A,
            bot: (_f = opts.authorBot) !== null && _f !== void 0 ? _f : false,
            username: (_g = opts.username) !== null && _g !== void 0 ? _g : "Alice",
            displayName: (_h = opts.username) !== null && _h !== void 0 ? _h : "Alice",
        },
        member: opts.webhookId ? null : { displayName: (_j = opts.username) !== null && _j !== void 0 ? _j : "Alice" },
        attachments: new Map(),
        channel: {
            id: channelId,
            type: discord_js_1.ChannelType.GuildText,
            messages: {
                fetch: (_k = opts.onFetch) !== null && _k !== void 0 ? _k : (() => __awaiter(void 0, void 0, void 0, function* () { return recentMap; })),
            },
            send: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                if (opts.onSend) {
                    yield opts.onSend(payload);
                }
                return payload;
            }),
        },
    };
};
const createMemoryStore = () => {
    const docs = new Map();
    const reads = [];
    const writes = [];
    const findOne = (filter) => __awaiter(void 0, void 0, void 0, function* () {
        reads.push(filter.userID);
        const doc = docs.get(filter.userID);
        if (!doc)
            return null;
        return { userID: doc.userID, messages: [...doc.messages] };
    });
    const findOneAndUpdate = (filter, update) => __awaiter(void 0, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f;
        const existing = (_a = docs.get(filter.userID)) !== null && _a !== void 0 ? _a : {
            userID: filter.userID,
            messages: [],
        };
        const pushed = (_d = (_c = (_b = update === null || update === void 0 ? void 0 : update.$push) === null || _b === void 0 ? void 0 : _b.messages) === null || _c === void 0 ? void 0 : _c.$each) !== null && _d !== void 0 ? _d : [];
        const slice = (_f = (_e = update === null || update === void 0 ? void 0 : update.$push) === null || _e === void 0 ? void 0 : _e.messages) === null || _f === void 0 ? void 0 : _f.$slice;
        const merged = [...existing.messages, ...pushed];
        const next = typeof slice === "number" && slice < 0 ? merged.slice(slice) : merged;
        const updated = { userID: filter.userID, messages: next };
        docs.set(filter.userID, updated);
        if (pushed.length >= 2) {
            writes.push({
                userID: filter.userID,
                userMsg: pushed[0].content,
                modelMsg: pushed[1].content,
            });
        }
        return updated;
    });
    return { docs, reads, writes, findOne, findOneAndUpdate };
};
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    const origFindOne = chatMemorySchema_1.default.findOne;
    const origFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origConsoleInfo = console.info;
    const origConsoleWarn = console.warn;
    const origConsoleError = console.error;
    const fakeClient = {
        user: { id: BOT_ID, username: "Seraphina" },
    };
    const setTestGuildConfig = () => {
        (0, configCache_1.setCachedGuildConfig)(GUILD_ID, {
            serverID: GUILD_ID,
            moodConfig: { seraphinaMood: "serene" },
            minecraftConfig: {
                enabled: true,
                channelID: MC_CHANNEL,
                webhookID: WEBHOOK_ID,
                bridgeBotID: "",
                achievementCommentaryEnabled: false,
                achievementCommentaryProbability: 0,
                globalCooldownSeconds: 0,
                perPlayerCooldownSeconds: 0,
            },
        });
    };
    const resetTestState = () => {
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, conversationQueue_1.resetAllConversationRuntimeState)();
        (0, generateSeraphinaConvoReply_1.resetConvoRuntimeConfig)();
        (0, generateSeraphinaConvoReply_1.configureConvoRuntime)({
            timeoutMs: 2000,
            maxRetries: 1,
            retryBaseDelayMs: 10,
            retryMaxJitterMs: 5,
        });
        setTestGuildConfig();
        seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
            return ({
                embeddings: undefined,
            });
        });
    };
    try {
        // ============================================================
        // 1. Two messages from the same normal Discord conversation process in FIFO order
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const gate1 = createDeferred();
            const events = [];
            const sent = [];
            let capturedHistoryOnMsg2 = [];
            seraphinaPrompt_1.genAI.chats.create = (opts) => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    var _b;
                    if (message.includes("first question")) {
                        events.push("gemini_start_1");
                        yield gate1.promise;
                        events.push("gemini_end_1");
                        return { text: "Answer 1" };
                    }
                    capturedHistoryOnMsg2 = (_b = opts.history) !== null && _b !== void 0 ? _b : [];
                    events.push("gemini_start_2");
                    events.push("gemini_end_2");
                    return { text: "Answer 2" };
                }),
            });
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "disc_fifo_1",
                content: "s! first question",
                onSend: (p) => {
                    events.push(`send_${p.content}`);
                    sent.push(p.content);
                },
            }));
            yield delay(20);
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "disc_fifo_2",
                content: "s! second question",
                onSend: (p) => {
                    events.push(`send_${p.content}`);
                    sent.push(p.content);
                },
            }));
            yield delay(25);
            assert_1.default.deepStrictEqual(events, ["gemini_start_1"], "Message 2 must not start before Message 1 finishes");
            gate1.resolve();
            yield Promise.all([p1, p2]);
            assert_1.default.deepStrictEqual(sent, ["Answer 1", "Answer 2"]);
            assert_1.default.deepStrictEqual(events, [
                "gemini_start_1",
                "gemini_end_1",
                "send_Answer 1",
                "gemini_start_2",
                "gemini_end_2",
                "send_Answer 2",
            ]);
            assert_1.default.strictEqual(capturedHistoryOnMsg2.length, 2, "Message 2 must see Message 1's persisted ChatMemory turn");
            assert_1.default.strictEqual(capturedHistoryOnMsg2[1].parts[0].text, "Answer 1");
            console.log("✓ Test 1 passed: Same Discord conversation processes strictly in FIFO order.");
        }
        // ============================================================
        // 2. Two Minecraft messages from the same player process in FIFO order
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const gate1 = createDeferred();
            const sent = [];
            const order = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    if (message.includes("mine iron")) {
                        order.push("start_1");
                        yield gate1.promise;
                        order.push("end_1");
                        return { text: "Iron is at Y=16" };
                    }
                    order.push("start_2");
                    order.push("end_2");
                    return { text: "Diamonds are at Y=-59" };
                }),
            });
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "mc_fifo_1",
                channelId: MC_CHANNEL,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! where do I mine iron?",
                onSend: (p) => {
                    order.push(`send_${p.content}`);
                    sent.push(p.content);
                },
            }));
            yield delay(20);
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "mc_fifo_2",
                channelId: MC_CHANNEL,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! what about diamonds?",
                onSend: (p) => {
                    order.push(`send_${p.content}`);
                    sent.push(p.content);
                },
            }));
            yield delay(20);
            assert_1.default.deepStrictEqual(order, ["start_1"]);
            gate1.resolve();
            yield Promise.all([p1, p2]);
            assert_1.default.deepStrictEqual(sent, ["Iron is at Y=16", "Diamonds are at Y=-59"]);
            assert_1.default.deepStrictEqual(store.writes.map((w) => w.userID), [
                `mc:${GUILD_ID}:name:steve`,
                `mc:${GUILD_ID}:name:steve`,
            ]);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Minecraft must remain isolated from cognition");
            console.log("✓ Test 2 passed: Same Minecraft player processes in FIFO order with identity preserved.");
        }
        // ============================================================
        // 3. Two different players process independently (no cross-player blocking)
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const slowSteve = createDeferred();
            const completed = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    if (message.includes("slow steve")) {
                        yield slowSteve.promise;
                        return { text: "Steve reply" };
                    }
                    return { text: "Alex fast reply" };
                }),
            });
            const pSteve = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "mc_steve_slow",
                channelId: MC_CHANNEL,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! slow steve prompt",
                onSend: (p) => completed.push(p.content),
            }));
            yield delay(15);
            const pAlex = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "mc_alex_fast",
                channelId: MC_CHANNEL,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Alex",
                content: "s! fast alex prompt",
                onSend: (p) => completed.push(p.content),
            }));
            yield pAlex;
            assert_1.default.deepStrictEqual(completed, ["Alex fast reply"], "Player B must finish without waiting for slow Player A");
            slowSteve.resolve();
            yield pSteve;
            assert_1.default.deepStrictEqual(completed, ["Alex fast reply", "Steve reply"]);
            console.log("✓ Test 3 passed: Different Minecraft players process independently.");
        }
        // ============================================================
        // 4. Different conversations belonging to the same user remain isolated
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const keyChanA = (0, conversationQueue_1.buildConversationQueueKey)({
                isMinecraftBridge: false,
                effectiveUserId: USER_A,
                guildId: GUILD_ID,
                channelId: CHANNEL_A,
                userId: USER_A,
            });
            const keyChanB = (0, conversationQueue_1.buildConversationQueueKey)({
                isMinecraftBridge: false,
                effectiveUserId: USER_A,
                guildId: GUILD_ID,
                channelId: CHANNEL_B,
                userId: USER_A,
            });
            assert_1.default.notStrictEqual(keyChanA, keyChanB);
            const slowChanA = createDeferred();
            const delivered = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    if (message.includes("channel A")) {
                        yield slowChanA.promise;
                        return { text: "Reply A" };
                    }
                    return { text: "Reply B" };
                }),
            });
            const pA = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "iso_chan_a",
                channelId: CHANNEL_A,
                authorId: USER_A,
                content: "s! hello from channel A",
                onSend: (p) => delivered.push(p.content),
            }));
            yield delay(15);
            const pB = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "iso_chan_b",
                channelId: CHANNEL_B,
                authorId: USER_A,
                content: "s! hello from channel B",
                onSend: (p) => delivered.push(p.content),
            }));
            yield pB;
            assert_1.default.deepStrictEqual(delivered, ["Reply B"], "Same user in a different channel must not be blocked by channel A");
            slowChanA.resolve();
            yield pA;
            assert_1.default.deepStrictEqual(delivered, ["Reply B", "Reply A"]);
            console.log("✓ Test 4 passed: Same user across separate channels remains isolated.");
        }
        // ============================================================
        // 5. Failed first request does not block subsequent messages
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    if (message.includes("boom")) {
                        throw new Error("Non-retryable crash");
                    }
                    return { text: "Recovered cleanly!" };
                }),
            });
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "fail_unblock_1",
                content: "s! boom first message",
                onSend: (p) => sent.push(p.content),
            }));
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "fail_unblock_2",
                content: "s! second message works",
                onSend: (p) => sent.push(p.content),
            }));
            yield Promise.all([p1, p2]);
            assert_1.default.deepStrictEqual(sent, [generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY, "Recovered cleanly!"]);
            assert_1.default.strictEqual(conversationQueue_1.conversationQueue.getStats().laneCount, 0);
            console.log("✓ Test 5 passed: Failed first request does not block subsequent messages.");
        }
        // ============================================================
        // 6. Queue overflow returns concise busy response (1 active + 3 waiting max)
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const gate = createDeferred();
            const sent = [];
            let geminiCount = 0;
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    var _b;
                    geminiCount++;
                    if (message.includes("msg 1")) {
                        yield gate.promise;
                    }
                    const match = message.match(/msg (\d)/);
                    return { text: `Reply ${(_b = match === null || match === void 0 ? void 0 : match[1]) !== null && _b !== void 0 ? _b : "?"}` };
                }),
            });
            // 1 active + 3 waiting = 4 accepted; 5th must overflow immediately with busy reply
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "ovf_1", content: "s! msg 1", onSend: (p) => sent.push(p.content) }));
            yield delay(15);
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "ovf_2", content: "s! msg 2", onSend: (p) => sent.push(p.content) }));
            const p3 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "ovf_3", content: "s! msg 3", onSend: (p) => sent.push(p.content) }));
            const p4 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "ovf_4", content: "s! msg 4", onSend: (p) => sent.push(p.content) }));
            const p5 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "ovf_5", content: "s! msg 5", onSend: (p) => sent.push(p.content) }));
            yield p5;
            assert_1.default.deepStrictEqual(sent, [generateSeraphinaConvoReply_1.CONVO_BUSY_REPLY], "5th concurrent message (exceeding 3 waiting) must receive busy response immediately");
            gate.resolve();
            yield Promise.all([p1, p2, p3, p4]);
            assert_1.default.strictEqual(geminiCount, 4, "Overflowed message must not call Gemini");
            assert_1.default.deepStrictEqual(sent, [
                generateSeraphinaConvoReply_1.CONVO_BUSY_REPLY,
                "Reply 1",
                "Reply 2",
                "Reply 3",
                "Reply 4",
            ]);
            assert_1.default.strictEqual(conversationQueue_1.conversationQueue.getStats().laneCount, 0);
            console.log("✓ Test 6 passed: Queue overflow returns busy reply while preserving FIFO for accepted messages.");
        }
        // ============================================================
        // 7. Global Gemini concurrency never exceeds configured limit
        // ============================================================
        {
            resetTestState();
            conversationQueue_1.geminiConcurrencyLimiter.configure({ maxConcurrent: 2, maxWaiters: 16, acquireTimeoutMs: 2000 });
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            let activeNow = 0;
            let maxObserved = 0;
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    activeNow++;
                    if (activeNow > maxObserved)
                        maxObserved = activeNow;
                    yield delay(30);
                    activeNow--;
                    return { text: "OK" };
                }),
            });
            const promises = Array.from({ length: 6 }, (_, i) => (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: `conc_${i}`,
                channelId: MC_CHANNEL,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: `Player${i}`,
                content: `s! hello ${i}`,
                onSend: (p) => sent.push(p.content),
            })));
            yield Promise.all(promises);
            assert_1.default.strictEqual(sent.length, 6);
            assert_1.default.ok(maxObserved <= 2, `Expected max concurrent <= 2, observed ${maxObserved}`);
            assert_1.default.strictEqual(maxObserved, 2, "Expected concurrency limiter to utilize configured limit of 2");
            assert_1.default.strictEqual(conversationQueue_1.geminiConcurrencyLimiter.getStats().inFlight, 0);
            console.log("✓ Test 7 passed: Global Gemini concurrency never exceeds configured limit.");
        }
        // ============================================================
        // 8 & 9. Queue cleanup after successful requests and after exceptions
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Clean!" }); }),
            });
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "clean_ok_1", content: "s! hi" }));
            assert_1.default.deepStrictEqual(conversationQueue_1.conversationQueue.getStats(), {
                activeConversations: 0,
                totalWaiting: 0,
                laneCount: 0,
            });
            assert_1.default.strictEqual(conversationQueue_1.geminiConcurrencyLimiter.getStats().inFlight, 0);
            // Force an unexpected exception inside queue task
            yield assert_1.default.rejects(() => conversationQueue_1.conversationQueue.enqueue("discord:g:c:err_lane", () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Forced lane exception");
            })), /Forced lane exception/);
            assert_1.default.deepStrictEqual(conversationQueue_1.conversationQueue.getStats(), {
                activeConversations: 0,
                totalWaiting: 0,
                laneCount: 0,
            });
            assert_1.default.strictEqual(conversationQueue_1.geminiConcurrencyLimiter.getStats().inFlight, 0);
            console.log("✓ Tests 8 & 9 passed: Queue and limiter clean up cleanly after successes and exceptions.");
        }
        // ============================================================
        // 10. Timeout releases queue and concurrency permit (plus stale queue handling)
        // ============================================================
        {
            resetTestState();
            conversationQueue_1.geminiConcurrencyLimiter.configure({ maxConcurrent: 1, maxWaiters: 8, acquireTimeoutMs: 2000 });
            (0, generateSeraphinaConvoReply_1.configureConvoRuntime)({ timeoutMs: 60, maxRetries: 1, retryBaseDelayMs: 5, retryMaxJitterMs: 0 });
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            let abortSignalFired = false;
            let callNum = 0;
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = (opts) => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    var _a, _b;
                    callNum++;
                    if (callNum === 1) {
                        (_b = (_a = opts.config) === null || _a === void 0 ? void 0 : _a.abortSignal) === null || _b === void 0 ? void 0 : _b.addEventListener("abort", () => {
                            abortSignalFired = true;
                        });
                        // Hang far longer than timeoutMs
                        yield delay(500);
                        return { text: "Too late" };
                    }
                    return { text: "Next message succeeded" };
                }),
            });
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "timeout_1",
                content: "s! slow hang",
                onSend: (p) => sent.push(p.content),
            }));
            yield delay(10);
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "timeout_2",
                content: "s! after timeout",
                onSend: (p) => sent.push(p.content),
            }));
            yield Promise.all([p1, p2]);
            assert_1.default.strictEqual(abortSignalFired, true, "AbortSignal must be triggered on timeout");
            assert_1.default.deepStrictEqual(sent, [generateSeraphinaConvoReply_1.CONVO_TIMEOUT_REPLY, "Next message succeeded"]);
            assert_1.default.strictEqual(conversationQueue_1.geminiConcurrencyLimiter.getStats().inFlight, 0);
            assert_1.default.strictEqual(conversationQueue_1.conversationQueue.getStats().laneCount, 0);
            // Also verify stale queue wait guard
            conversationQueue_1.conversationQueue.configure({ maxWaitingPerConversation: 3, maxQueueWaitMs: 35 });
            (0, generateSeraphinaConvoReply_1.configureConvoRuntime)({ timeoutMs: 2000 });
            const sentStale = [];
            let staleGeminiCalls = 0;
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    staleGeminiCalls++;
                    yield delay(70);
                    return { text: "First done" };
                }),
            });
            const ps1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "stale_1", content: "s! hold lane", onSend: (p) => sentStale.push(p.content) }));
            yield delay(5);
            const ps2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "stale_2", content: "s! becomes stale", onSend: (p) => sentStale.push(p.content) }));
            yield Promise.all([ps1, ps2]);
            assert_1.default.strictEqual(staleGeminiCalls, 1, "Stale queued message must not invoke Gemini");
            assert_1.default.deepStrictEqual(sentStale, ["First done", generateSeraphinaConvoReply_1.CONVO_TIMEOUT_REPLY]);
            console.log("✓ Test 10 passed: Timeout aborts cleanly, releases queue & permit, and stale guard protects queue.");
        }
        // ============================================================
        // 11. Duplicate message delivery does not generate duplicate responses
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            let geminiCalls = 0;
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    geminiCalls++;
                    return { text: "Single reply" };
                }),
            });
            const msg = makeFakeMessage({
                id: "1312345678909999999",
                content: "s! duplicate gateway event",
                onSend: (p) => sent.push(p.content),
            });
            yield Promise.all([
                (0, handleSeraphinaTalk_1.default)(fakeClient, msg),
                (0, handleSeraphinaTalk_1.default)(fakeClient, msg),
            ]);
            assert_1.default.strictEqual(geminiCalls, 1, "Duplicate message ID must only invoke Gemini once");
            assert_1.default.deepStrictEqual(sent, ["Single reply"]);
            console.log("✓ Test 11 passed: Duplicate message delivery does not generate duplicate responses.");
        }
        // ============================================================
        // 12. Gemini success followed by MongoDB failure still preserves the valid response
        // ============================================================
        {
            resetTestState();
            const sent = [];
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () { return null; });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                const err = new Error("MongoNetworkError: write timeout");
                err.code = "MONGO_TIMEOUT";
                throw err;
            });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Valid Gemini reply!" }); }),
            });
            // Path A: Through handleSeraphinaTalk
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "mongo_fail_handler",
                content: "s! test mongo write failure",
                onSend: (p) => sent.push(p.content),
            }));
            assert_1.default.deepStrictEqual(sent, ["Valid Gemini reply!"], "Valid reply must still be delivered even if MongoDB persistence fails");
            // Path B: Direct generateSeraphinaConvoReply call
            const directReply = yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", USER_A, "direct mongo fail", "", "", null);
            assert_1.default.strictEqual(directReply, "Valid Gemini reply!", "Direct call must return valid reply even when appendChatMemoryTurn fails");
            console.log("✓ Test 12 passed: Gemini success followed by MongoDB write failure still delivers valid reply.");
        }
        // ============================================================
        // 13. Unsent responses are not persisted as delivered
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Never delivered" }); }),
            });
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "unsent_1",
                content: "s! discord will fail send",
                onSend: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Discord 50013 Missing Permissions");
                }),
            }));
            assert_1.default.strictEqual(store.writes.length, 0, "Unsent response must NOT be persisted into ChatMemory");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0);
            console.log("✓ Test 13 passed: Unsent responses are never persisted as delivered.");
        }
        // ============================================================
        // 14. Fallback messages are excluded from future context
        // ============================================================
        {
            const recent = [
                {
                    id: "m1",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY,
                    createdTimestamp: 1000,
                },
                {
                    id: "m2",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: generateSeraphinaConvoReply_1.CONVO_BUSY_REPLY,
                    createdTimestamp: 2000,
                },
                {
                    id: "m3",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: generateSeraphinaConvoReply_1.CONVO_TIMEOUT_REPLY,
                    createdTimestamp: 3000,
                },
                {
                    id: "m4",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: generateSeraphinaConvoReply_1.CONVO_QUOTA_REPLY,
                    createdTimestamp: 4000,
                },
                {
                    id: "m5",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: translateMinecraftMessage_1.TRANSLATION_FAILURE_MESSAGE,
                    createdTimestamp: 5000,
                },
                {
                    id: "m6",
                    author: { id: BOT_ID, bot: true, username: "Seraphina" },
                    content: "Actual helpful reply",
                    createdTimestamp: 6000,
                },
            ];
            const filtered = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recent, { id: "curr", author: { id: USER_A } }, BOT_ID, []);
            assert_1.default.deepStrictEqual(filtered.map((m) => m.id), ["m6"], "All fallback/error replies from Seraphina must be excluded from future channelContext");
            console.log("✓ Test 14 passed: Fallback messages are excluded from future channel context.");
        }
        // ============================================================
        // 15. Empty / safety-blocked responses produce structured diagnostic logs (without private prompt content)
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const loggedErrors = [];
            console.error = (...args) => {
                loggedErrors.push(args.map(String).join(" "));
            };
            const secretUserPrompt = "super secret private user text 998877";
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    return ({
                        text: undefined,
                        promptFeedback: { blockReason: "SAFETY" },
                        candidates: [
                            {
                                finishReason: "SAFETY",
                                safetyRatings: [
                                    {
                                        category: "HARM_CATEGORY_HARASSMENT",
                                        probability: "LOW",
                                        blocked: true,
                                    },
                                ],
                                content: { parts: [{ thought: true, text: "internal" }] },
                            },
                        ],
                    });
                }),
            });
            try {
                yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                    id: "safety_diag_1",
                    content: `s! ${secretUserPrompt}`,
                    onSend: (p) => sent.push(p.content),
                }));
            }
            finally {
                console.error = origConsoleError;
            }
            assert_1.default.deepStrictEqual(sent, [generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY]);
            const diagLogRaw = loggedErrors.find((l) => l.includes("seraphina_conversation"));
            assert_1.default.ok(diagLogRaw, "Expected structured diagnostic JSON log for safety-blocked response");
            const diag = JSON.parse(diagLogRaw);
            assert_1.default.strictEqual(diag.correlationId, "safety_diag_1");
            assert_1.default.strictEqual(diag.outcome, "safety_blocked");
            assert_1.default.strictEqual(diag.failureStage, "gemini");
            assert_1.default.strictEqual(diag.emptyMetadata.blockReason, "SAFETY");
            assert_1.default.strictEqual(diag.emptyMetadata.finishReason, "SAFETY");
            assert_1.default.strictEqual(diag.emptyMetadata.partCount, 1);
            assert_1.default.strictEqual(diag.emptyMetadata.thoughtOnly, true);
            assert_1.default.strictEqual(diag.emptyMetadata.safetyRatings.length, 1);
            assert_1.default.ok(!diagLogRaw.includes(secretUserPrompt), "Diagnostics must NEVER log private user conversation text");
            assert_1.default.ok(!diagLogRaw.includes(USER_A), "Diagnostics must mask raw user IDs");
            assert_1.default.strictEqual(diag.conversationId, (0, conversationQueue_1.formatSafeConversationKey)((0, conversationQueue_1.buildConversationQueueKey)({
                isMinecraftBridge: false,
                effectiveUserId: USER_A,
                guildId: GUILD_ID,
                channelId: CHANNEL_A,
                userId: USER_A,
            })));
            console.log("✓ Test 15 passed: Safety/empty responses log rich privacy-safe diagnostics.");
        }
        // ============================================================
        // 16. Transient retry occurs at most once and stays inside the FIFO slot
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            // 16A: Transient 503 on attempt 1 -> succeeds on attempt 2, message 2 does not overtake
            let msg1Attempts = 0;
            const sent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                    if (message.includes("transient 1")) {
                        msg1Attempts++;
                        if (msg1Attempts === 1) {
                            const err = new Error("503 Service Unavailable");
                            err.status = 503;
                            throw err;
                        }
                        return { text: "Succeeded on retry!" };
                    }
                    return { text: "Second after retry" };
                }),
            });
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "retry_ok_1",
                content: "s! transient 1",
                onSend: (p) => sent.push(p.content),
            }));
            yield delay(5);
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "retry_ok_2",
                content: "s! follow up 2",
                onSend: (p) => sent.push(p.content),
            }));
            yield Promise.all([p1, p2]);
            assert_1.default.strictEqual(msg1Attempts, 2);
            assert_1.default.deepStrictEqual(sent, ["Succeeded on retry!", "Second after retry"]);
            // 16B: Persistent 503 retries at most once (2 total attempts)
            let persistentAttempts = 0;
            const sentPersistent = [];
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    persistentAttempts++;
                    const err = new Error("503 Service Unavailable");
                    err.status = 503;
                    throw err;
                }),
            });
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "retry_cap_1",
                content: "s! persistent 503",
                onSend: (p) => sentPersistent.push(p.content),
            }));
            assert_1.default.strictEqual(persistentAttempts, 2, "Transient error must retry at most once (2 total attempts)");
            assert_1.default.deepStrictEqual(sentPersistent, [generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY]);
            console.log("✓ Test 16 passed: Transient retry occurs at most once and stays inside the FIFO slot.");
        }
        // ============================================================
        // 17. Non-retryable failures do not retry (400, 401, 403, daily quota, safety)
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const cases = [
                {
                    name: "400 invalid request",
                    errFactory: () => Object.assign(new Error("Invalid argument"), { status: 400 }),
                    expectedReply: generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY,
                },
                {
                    name: "401 auth failure",
                    errFactory: () => Object.assign(new Error("Unauthorized"), { status: 401 }),
                    expectedReply: generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY,
                },
                {
                    name: "403 forbidden",
                    errFactory: () => Object.assign(new Error("Forbidden"), { status: 403 }),
                    expectedReply: generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY,
                },
                {
                    name: "429 daily quota exhausted",
                    errFactory: () => Object.assign(new Error("Quota exceeded for quota metric GenerateRequestsPerDay"), { status: 429 }),
                    expectedReply: generateSeraphinaConvoReply_1.CONVO_QUOTA_REPLY,
                },
            ];
            for (let i = 0; i < cases.length; i++) {
                const c = cases[i];
                let attempts = 0;
                const sent = [];
                seraphinaPrompt_1.genAI.chats.create = () => ({
                    sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                        attempts++;
                        throw c.errFactory();
                    }),
                });
                yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                    id: `nonretry_${i}`,
                    content: `s! nonretry case ${i}`,
                    onSend: (p) => sent.push(p.content),
                }));
                assert_1.default.strictEqual(attempts, 1, `${c.name} must NOT retry`);
                assert_1.default.deepStrictEqual(sent, [c.expectedReply]);
            }
            // Safety block also must not retry
            let safetyAttempts = 0;
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    safetyAttempts++;
                    return { text: undefined, promptFeedback: { blockReason: "SAFETY" } };
                }),
            });
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({ id: "nonretry_safety", content: "s! blocked" }));
            assert_1.default.strictEqual(safetyAttempts, 1, "Safety block must NOT retry");
            console.log("✓ Test 17 passed: Non-retryable errors and daily quota exhaustion never retry.");
        }
        // ============================================================
        // 18. Discord delivery failures do not block queue + 2000-char cap + allowedMentions + thinkingConfig + fetch resilience
        // ============================================================
        {
            resetTestState();
            const store = createMemoryStore();
            chatMemorySchema_1.default.findOne = store.findOne;
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const payloads = [];
            let capturedCreateConfig = null;
            const hugeReply = "A".repeat(2500);
            seraphinaPrompt_1.genAI.chats.create = (opts) => {
                capturedCreateConfig = opts.config;
                return {
                    sendMessage: (_a) => __awaiter(void 0, [_a], void 0, function* ({ message }) {
                        if (message.includes("first fail send")) {
                            return { text: "Reply that fails delivery" };
                        }
                        return { text: hugeReply };
                    }),
                };
            };
            const p1 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "deliv_1",
                content: "s! first fail send",
                onSend: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Transient Discord 500");
                }),
            }));
            const p2 = (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage({
                id: "deliv_2",
                content: "s! second long reply with failed fetch",
                onFetch: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Discord fetch 503");
                }),
                onSend: (payload) => {
                    payloads.push(payload);
                },
            }));
            yield Promise.all([p1, p2]);
            assert_1.default.strictEqual(payloads.length, 1);
            assert_1.default.ok(payloads[0].content.length <= handleSeraphinaTalk_1.DISCORD_MAX_MESSAGE_LENGTH, "Discord reply must respect 2000-char limit");
            assert_1.default.deepStrictEqual(payloads[0].allowedMentions, { parse: [] });
            assert_1.default.strictEqual(store.writes.length, 1, "Only the delivered message must be persisted to ChatMemory");
            assert_1.default.strictEqual(store.writes[0].userMsg, "second long reply with failed fetch");
            // Verify thinkingConfig & removed BLOCK_LOW_AND_ABOVE safetySettings
            assert_1.default.deepStrictEqual(capturedCreateConfig.thinkingConfig, {
                includeThoughts: false,
            });
            assert_1.default.strictEqual(capturedCreateConfig.safetySettings, undefined, "Overly strict BLOCK_LOW_AND_ABOVE safetySettings must be removed");
            assert_1.default.deepStrictEqual((0, generateSeraphinaConvoReply_1.buildConvoThinkingConfig)("gemini-3.5-flash-lite"), {
                includeThoughts: false,
            });
            assert_1.default.deepStrictEqual((0, generateSeraphinaConvoReply_1.buildConvoThinkingConfig)("gemini-2.5-flash-lite"), {
                thinkingBudget: 0,
                includeThoughts: false,
            });
            assert_1.default.strictEqual(conversationQueue_1.conversationQueue.getStats().laneCount, 0);
            console.log("✓ Test 18 passed: Discord delivery failure resilience, 2000-char cap, allowedMentions, fetch resilience, and thinkingConfig verified.");
        }
        console.log("\nAll 18 Conversation Reliability, Queue & Concurrency Tests Passed Successfully!");
    }
    finally {
        console.info = origConsoleInfo;
        console.warn = origConsoleWarn;
        console.error = origConsoleError;
        chatMemorySchema_1.default.findOne = origFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, conversationQueue_1.resetAllConversationRuntimeState)();
        (0, generateSeraphinaConvoReply_1.resetConvoRuntimeConfig)();
        (0, configCache_1.invalidateGuildConfigCache)(GUILD_ID);
    }
});
runTests().catch((err) => {
    console.error("Conversation reliability tests failed:", err);
    process.exit(1);
});
