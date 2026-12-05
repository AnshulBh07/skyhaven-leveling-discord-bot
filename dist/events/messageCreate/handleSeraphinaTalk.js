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
exports.shouldQueueCognition = exports.truncateDiscordReply = exports.DISCORD_MAX_MESSAGE_LENGTH = exports.buildCognitionInteraction = exports.getSpeakerName = exports.buildRetrievalQuery = exports.MAX_COGNITION_CHANNEL_CHARS = exports.MAX_COGNITION_CHANNEL_LINES = exports.formatChannelContext = exports.deduplicateChannelMessages = exports.MAX_TIMESTAMP_DELTA_MS = void 0;
const crypto_1 = __importDefault(require("crypto"));
const discord_js_1 = require("discord.js");
const configCache_1 = require("../../utils/configCache");
const generateSeraphinaConvoReply_1 = require("../../utils/LLMUtils/generateSeraphinaConvoReply");
const commandKnowledgeBaseUtils_1 = require("../../utils/commandKnowledgeBaseUtils");
const generateCommandQueryReply_1 = require("../../utils/LLMUtils/generateCommandQueryReply");
const seraphinaImageAnalysis_1 = require("../../utils/LLMUtils/seraphinaImageAnalysis");
const chatMemorySchema_1 = __importDefault(require("../../models/chatMemorySchema"));
const chatMemoryUtils_1 = require("../../utils/chatMemoryUtils");
const conversationQueue_1 = require("../../utils/conversationQueue");
const retrieveMemories_1 = require("../../cognition/vector/retrieveMemories");
const cognitionQueue_1 = require("../../cognition/queues.ts/cognitionQueue");
const minecraft_1 = require("../../commands/moderation/subcommands/minecraft");
const minecraftBridgeUtils_1 = require("../../utils/minecraftBridgeUtils");
// Flow for cognition and reply is given below, we try to simulate human thinking
// message
// ↓
// detect type
// ↓
// enqueue per-conversation FIFO lane
// ↓
// retrieve memories (so that new reply has knowledge of older one too)
// ↓
// generate reply (bounded global Gemini concurrency, timeout, single transient retry)
// ↓
// deliver reply to Discord
// ↓
// persist ChatMemory (non-fatal) & enqueue cognition worker
const TRIVIAL_GREETINGS = new Set([
    "hi", "hello", "hey", "heya", "yo", "sup",
    "gm", "gn", "good morning", "good night",
    "ok", "okay", "k", "kk", "cool", "nice",
    "ty", "thx", "thanks", "thank you",
    "bye", "cya", "gnite",
]);
// 10 minutes maximum delta between Discord message creation and ChatMemory save
exports.MAX_TIMESTAMP_DELTA_MS = 10 * 60 * 1000;
const deduplicateChannelMessages = (recentMsgsChronological, currentMessage, clientUserId, memoryMessages) => {
    // Track which ChatMemory message indices have already matched a channel message
    const consumedMemoryIndices = new Set();
    const currentSpeaker = (0, minecraftBridgeUtils_1.getLogicalChannelSpeaker)(currentMessage, clientUserId);
    return recentMsgsChronological.filter((msg) => {
        // 1. Never include the current user message being processed (it goes to Latest User Message)
        if (msg.id === currentMessage.id)
            return false;
        const msgSpeaker = (0, minecraftBridgeUtils_1.getLogicalChannelSpeaker)(msg, clientUserId);
        // 1b. Exclude Seraphina's own fallback/busy/error messages so they never pollute future channelContext
        if (msg.author.id === clientUserId &&
            (0, generateSeraphinaConvoReply_1.isConvoFallbackReply)(msgSpeaker.normalizedContent)) {
            return false;
        }
        // 2. Messages from other guild members (or other Minecraft players sharing a webhook) are never
        // in ChatMemory (which is 1-on-1 between speaker and Seraphina). Always preserve them.
        if (msgSpeaker.speakerKey !== currentSpeaker.speakerKey && msg.author.id !== clientUserId) {
            return true;
        }
        // 3. Candidate message from current speaker or Seraphina:
        const isUserMsg = msgSpeaker.speakerKey === currentSpeaker.speakerKey;
        const expectedRole = isUserMsg ? "user" : "model";
        const normalizedContent = msgSpeaker.normalizedContent;
        // 4. Check for an unconsumed matching turn in ChatMemory
        let matchedIndex = -1;
        for (let i = 0; i < memoryMessages.length; i++) {
            if (consumedMemoryIndices.has(i))
                continue;
            const mem = memoryMessages[i];
            if (mem.role !== expectedRole)
                continue;
            const memContent = (mem.content || "").trim();
            if (memContent !== normalizedContent)
                continue;
            // If both timestamps are available, ensure they are within a reasonable conversation window
            if (typeof msg.createdTimestamp === "number" &&
                typeof mem.timeStamp === "number" &&
                msg.createdTimestamp > 0 &&
                mem.timeStamp > 0) {
                const delta = Math.abs(msg.createdTimestamp - mem.timeStamp);
                if (delta > exports.MAX_TIMESTAMP_DELTA_MS) {
                    continue;
                }
            }
            matchedIndex = i;
            break;
        }
        // If this channel message matches an unconsumed ChatMemory turn:
        if (matchedIndex !== -1) {
            consumedMemoryIndices.add(matchedIndex);
            // It is demonstrably represented in ChatMemory (which is fed into Gemini chat.history).
            // Exclude from channelContext to avoid duplicate history.
            return false;
        }
        // If not found in ChatMemory:
        // Retain in channelContext. This preserves:
        // - Distinct messages with repeated content (once ChatMemory occurrences are exhausted)
        // - Older messages outside the ChatMemory window
        // - Messages when ChatMemory is missing or empty
        // - Referenced messages not in ChatMemory
        return true;
    });
};
exports.deduplicateChannelMessages = deduplicateChannelMessages;
const formatChannelContext = (channelMsgs, clientUserId) => {
    return channelMsgs.length
        ? channelMsgs
            .map((msg) => {
            const { displayName, normalizedContent } = (0, minecraftBridgeUtils_1.getLogicalChannelSpeaker)(msg, clientUserId);
            return `${displayName} : ${normalizedContent}`;
        })
            .join("\n")
        : "";
};
exports.formatChannelContext = formatChannelContext;
exports.MAX_COGNITION_CHANNEL_LINES = 5;
exports.MAX_COGNITION_CHANNEL_CHARS = 800;
const buildRetrievalQuery = (userMsg) => {
    return userMsg.trim();
};
exports.buildRetrievalQuery = buildRetrievalQuery;
const getSpeakerName = (message) => {
    var _a;
    return (((_a = message.member) === null || _a === void 0 ? void 0 : _a.displayName) ||
        message.author.displayName ||
        message.author.username ||
        "Unknown");
};
exports.getSpeakerName = getSpeakerName;
const boundChannelContextForCognition = (channelContext) => {
    if (!channelContext || !channelContext.trim())
        return "";
    const lines = channelContext
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
    if (!lines.length)
        return "";
    const latestLines = lines.slice(-exports.MAX_COGNITION_CHANNEL_LINES);
    const selected = [];
    let totalLength = 0;
    for (let i = latestLines.length - 1; i >= 0; i--) {
        const line = latestLines[i];
        const addedLength = selected.length > 0 ? line.length + 1 : line.length;
        if (totalLength + addedLength <= exports.MAX_COGNITION_CHANNEL_CHARS) {
            selected.unshift(line);
            totalLength += addedLength;
        }
        else {
            if (selected.length === 0) {
                selected.unshift(line.slice(0, exports.MAX_COGNITION_CHANNEL_CHARS));
            }
            break;
        }
    }
    return selected.join("\n");
};
const buildCognitionInteraction = (speakerName, userMsg, seraphinaReply, channelContext) => {
    const boundedChannelContext = boundChannelContextForCognition(channelContext);
    const sections = [
        `## Current Speaker (Target User)\n${speakerName}`,
        `## Current User Message\n${speakerName}: ${userMsg.trim()}`,
        `## Seraphina's Actual Reply\nSeraphina: ${seraphinaReply.trim()}`,
    ];
    if (boundedChannelContext.length > 0) {
        sections.push(`## Recent Channel Context — Read-Only Background Reference\n${boundedChannelContext}`);
    }
    return sections.join("\n\n");
};
exports.buildCognitionInteraction = buildCognitionInteraction;
exports.DISCORD_MAX_MESSAGE_LENGTH = 2000;
const truncateDiscordReply = (content, maxLength = exports.DISCORD_MAX_MESSAGE_LENGTH) => {
    const trimmed = content.trim();
    if (trimmed.length <= maxLength)
        return trimmed;
    return `${trimmed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
};
exports.truncateDiscordReply = truncateDiscordReply;
const safeSendChannelReply = (channel, content) => __awaiter(void 0, void 0, void 0, function* () {
    const safeContent = (0, exports.truncateDiscordReply)(content, exports.DISCORD_MAX_MESSAGE_LENGTH);
    if (!safeContent) {
        return { sent: false, durationMs: 0, errorCode: "EMPTY_CONTENT" };
    }
    const sendStart = Date.now();
    try {
        yield channel.send({
            content: safeContent,
            allowedMentions: { parse: [] },
        });
        return {
            sent: true,
            durationMs: Math.max(0, Date.now() - sendStart),
            errorCode: null,
        };
    }
    catch (sendErr) {
        const errorCode = typeof (sendErr === null || sendErr === void 0 ? void 0 : sendErr.code) === "string" || typeof (sendErr === null || sendErr === void 0 ? void 0 : sendErr.code) === "number"
            ? String(sendErr.code)
            : (sendErr === null || sendErr === void 0 ? void 0 : sendErr.name) || "DISCORD_SEND_ERROR";
        return {
            sent: false,
            durationMs: Math.max(0, Date.now() - sendStart),
            errorCode,
        };
    }
});
const shouldQueueCognition = (userMsg, seraphinaReply, isTrivial) => {
    if (!userMsg || !userMsg.trim())
        return false;
    if (isTrivial)
        return false;
    if (!seraphinaReply || !seraphinaReply.trim())
        return false;
    if ((0, generateSeraphinaConvoReply_1.isConvoFallbackReply)(seraphinaReply))
        return false;
    return true;
};
exports.shouldQueueCognition = shouldQueueCognition;
const execute = (client, message) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    try {
        const guild = message.guild;
        const channel = message.channel;
        const msg = message.content;
        const guildId = (_a = message.guildId) !== null && _a !== void 0 ? _a : guild === null || guild === void 0 ? void 0 : guild.id;
        if (!guildId ||
            (message.guildId && (guild === null || guild === void 0 ? void 0 : guild.id) && message.guildId !== guild.id) ||
            !channel ||
            channel.type != discord_js_1.ChannelType.GuildText ||
            !message.content.length)
            return;
        // Never process Seraphina's own messages
        if (client.user && message.author.id === client.user.id)
            return;
        const isBotOrWebhook = Boolean(message.author.bot || message.webhookId);
        // Fast path for normal human Discord users: ignore non-s! messages without config lookup
        if (!isBotOrWebhook && !msg.startsWith("s!") && !msg.startsWith("S!"))
            return;
        const guildConfig = yield (0, configCache_1.getCachedGuildConfig)(guildId);
        if (!guildConfig)
            return;
        const { seraphinaMood } = guildConfig.moodConfig;
        let effectiveUserId = message.author.id;
        let userMsg = msg.slice(2).trim();
        let isMinecraftBridge = false;
        if (isBotOrWebhook) {
            const mcConfig = (0, minecraft_1.resolveMinecraftConfig)(guildConfig.minecraftConfig);
            const mcMessage = (0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(message, mcConfig, (_b = client.user) === null || _b === void 0 ? void 0 : _b.id, (_c = client.user) === null || _c === void 0 ? void 0 : _c.username, guildConfig.serverID);
            if (!mcMessage)
                return;
            effectiveUserId = mcMessage.actorId;
            userMsg = mcMessage.userMsg;
            isMinecraftBridge = true;
        }
        const channelId = (_e = (_d = message.channelId) !== null && _d !== void 0 ? _d : channel.id) !== null && _e !== void 0 ? _e : "default";
        const correlationId = message.id || crypto_1.default.randomUUID();
        const source = isMinecraftBridge ? "minecraft" : "discord";
        // Prevent duplicate Discord gateway deliveries from generating duplicate AI replies
        if (!(0, conversationQueue_1.tryMarkConversationMessageProcessed)({
            guildId,
            channelId,
            messageId: message.id,
            content: message.content,
        })) {
            return;
        }
        // check if the message has images alongside content (normal Discord users only)
        const msg_attachments = isMinecraftBridge
            ? []
            : Array.from(message.attachments.entries()).map(([_, atch]) => atch);
        // message contains an image, user is most likely asking for an analysis so do it
        if (msg_attachments.length &&
            msg_attachments.every((attachment) => { var _a; return (_a = attachment.contentType) === null || _a === void 0 ? void 0 : _a.includes("image/"); })) {
            // send only the first image
            const imageAnalysisResult = yield (0, seraphinaImageAnalysis_1.seraphinaAnalyzeImage)(message.author.id, msg_attachments[0], userMsg, seraphinaMood);
            yield channel.send({ content: imageAnalysisResult });
            return;
        }
        // first check if it is a command query, if so generate a command query reply (normal Discord users only)
        if (!isMinecraftBridge && (0, commandKnowledgeBaseUtils_1.getIntentScore)(userMsg) > 5) {
            // get command
            const normalizedMsg = userMsg.toLowerCase().replace(/[^\w\s/]/g, "");
            const command = (0, commandKnowledgeBaseUtils_1.matchCommand)(normalizedMsg);
            if (!command) {
                yield channel.send({
                    content: "Hmm… I’m not sure which command that was about. Can you rephrase it?",
                });
                return;
            }
            const commandReply = yield (0, generateCommandQueryReply_1.generateCommandQueryReply)(userMsg, command, seraphinaMood, message.author.id);
            yield channel.send({ content: commandReply });
            return;
        }
        const requestReceivedAt = Date.now();
        const conversationKey = (0, conversationQueue_1.buildConversationQueueKey)({
            isMinecraftBridge,
            effectiveUserId,
            guildId,
            channelId,
            userId: message.author.id,
        });
        const safeConversationId = (0, conversationQueue_1.formatSafeConversationKey)(conversationKey);
        const enqueueResult = yield conversationQueue_1.conversationQueue.enqueue(conversationKey, (_a) => __awaiter(void 0, [_a], void 0, function* ({ queueWaitMs, stale }) {
            var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0;
            if (stale) {
                const staleSend = yield safeSendChannelReply(channel, generateSeraphinaConvoReply_1.CONVO_TIMEOUT_REPLY);
                (0, conversationQueue_1.logConversationDiagnostics)({
                    event: "seraphina_conversation",
                    correlationId,
                    conversationId: safeConversationId,
                    source,
                    outcome: "queue_stale",
                    failureStage: "queue",
                    queueWaitMs,
                    mongoReadMs: 0,
                    geminiMs: 0,
                    discordSendMs: staleSend.durationMs,
                    mongoWriteMs: 0,
                    totalMs: Math.max(0, Date.now() - requestReceivedAt),
                    retryCount: 0,
                    httpStatus: null,
                    errorCode: staleSend.sent ? "QUEUE_STALE" : staleSend.errorCode,
                    emptyMetadata: null,
                });
                return;
            }
            const retrievalQuery = (0, exports.buildRetrievalQuery)(userMsg);
            // Check if message is a trivial greeting/acknowledgment to skip expensive memory embedding & search
            const normalizedForCheck = retrievalQuery
                .toLowerCase()
                .replace(/[^\w\s]/g, "")
                .trim();
            const isTrivial = TRIVIAL_GREETINGS.has(normalizedForCheck);
            let mongoReadMs = 0;
            let mongoReadFailed = false;
            let discordFetchFailed = false;
            // Parallelize ChatMemory read, memory retrieval (normal Discord users only; Minecraft identities bypass long-term memory),
            // and Discord channel history fetch INSIDE the per-conversation FIFO lane so each turn sees the prior turn's state.
            const [userChats, pastMemories, recentMsgs] = yield Promise.all([
                (() => __awaiter(void 0, void 0, void 0, function* () {
                    var _a, _b;
                    const readStart = Date.now();
                    try {
                        return (yield chatMemorySchema_1.default.findOne({
                            userID: effectiveUserId,
                        }));
                    }
                    catch (readErr) {
                        mongoReadFailed = true;
                        console.error("ChatMemory read failed; continuing with empty history:", (_b = (_a = readErr === null || readErr === void 0 ? void 0 : readErr.code) !== null && _a !== void 0 ? _a : readErr === null || readErr === void 0 ? void 0 : readErr.name) !== null && _b !== void 0 ? _b : "MONGO_READ_ERROR");
                        return null;
                    }
                    finally {
                        mongoReadMs = Math.max(0, Date.now() - readStart);
                    }
                }))(),
                isMinecraftBridge || !retrievalQuery || isTrivial
                    ? Promise.resolve("")
                    : (0, retrieveMemories_1.retriveRelatedMemories)(retrievalQuery, effectiveUserId).catch((err) => {
                        console.error("Memory retrieval failed : ", err);
                        return "";
                    }),
                channel.messages.fetch({ limit: 20 }).catch((fetchErr) => {
                    var _a, _b;
                    discordFetchFailed = true;
                    console.warn("Discord channel history fetch failed; continuing with empty context:", (_b = (_a = fetchErr === null || fetchErr === void 0 ? void 0 : fetchErr.code) !== null && _a !== void 0 ? _a : fetchErr === null || fetchErr === void 0 ? void 0 : fetchErr.name) !== null && _b !== void 0 ? _b : "DISCORD_FETCH_ERROR");
                    return new Map();
                }),
            ]);
            // Deduplicate: Direct conversation between user and Seraphina is already provided via
            // ChatMemory.history in generateSeraphinaConvoReply. Filter out only messages that are
            // demonstrably present in userChats.messages, accounting for role, occurrences, and timestamps.
            const chronologicalRecentMsgs = Array.from(recentMsgs.values()).reverse();
            const dedupedChannelMsgs = (0, exports.deduplicateChannelMessages)(chronologicalRecentMsgs, message, ((_b = client.user) === null || _b === void 0 ? void 0 : _b.id) || "", (userChats === null || userChats === void 0 ? void 0 : userChats.messages) || []);
            const channelContext = (0, exports.formatChannelContext)(dedupedChannelMsgs, ((_c = client.user) === null || _c === void 0 ? void 0 : _c.id) || "");
            const execCtx = {
                correlationId,
                source,
                conversationKey,
                deferMemoryPersistence: true,
            };
            const userTimeStamp = Date.now();
            const seraphinaReply = yield (0, conversationQueue_1.runWithConvoExecutionContext)(execCtx, () => (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)(seraphinaMood, effectiveUserId, userMsg, pastMemories, channelContext, userChats !== null && userChats !== void 0 ? userChats : null));
            const genResult = execCtx.result;
            const replyToSend = isMinecraftBridge
                ? (0, minecraftBridgeUtils_1.sanitizeMinecraftDirectReply)(seraphinaReply)
                : seraphinaReply;
            if (!replyToSend || !replyToSend.trim()) {
                (0, conversationQueue_1.logConversationDiagnostics)({
                    event: "seraphina_conversation",
                    correlationId,
                    conversationId: safeConversationId,
                    source,
                    outcome: (_d = genResult === null || genResult === void 0 ? void 0 : genResult.outcome) !== null && _d !== void 0 ? _d : "empty_response",
                    failureStage: (_e = genResult === null || genResult === void 0 ? void 0 : genResult.failureStage) !== null && _e !== void 0 ? _e : "gemini",
                    queueWaitMs,
                    mongoReadMs,
                    geminiMs: (_f = genResult === null || genResult === void 0 ? void 0 : genResult.geminiDurationMs) !== null && _f !== void 0 ? _f : 0,
                    discordSendMs: 0,
                    mongoWriteMs: 0,
                    totalMs: Math.max(0, Date.now() - requestReceivedAt),
                    retryCount: (_g = genResult === null || genResult === void 0 ? void 0 : genResult.retryCount) !== null && _g !== void 0 ? _g : 0,
                    httpStatus: (_h = genResult === null || genResult === void 0 ? void 0 : genResult.httpStatus) !== null && _h !== void 0 ? _h : null,
                    errorCode: (_j = genResult === null || genResult === void 0 ? void 0 : genResult.errorCode) !== null && _j !== void 0 ? _j : "EMPTY_SANITIZED_REPLY",
                    emptyMetadata: (_k = genResult === null || genResult === void 0 ? void 0 : genResult.emptyMetadata) !== null && _k !== void 0 ? _k : null,
                });
                return;
            }
            const sendResult = yield safeSendChannelReply(channel, replyToSend);
            if (!sendResult.sent) {
                // Never persist an unsent response into ChatMemory or enqueue cognition.
                (0, conversationQueue_1.logConversationDiagnostics)({
                    event: "seraphina_conversation",
                    correlationId,
                    conversationId: safeConversationId,
                    source,
                    outcome: "discord_delivery_failed",
                    failureStage: "discord_delivery",
                    queueWaitMs,
                    mongoReadMs,
                    geminiMs: (_l = genResult === null || genResult === void 0 ? void 0 : genResult.geminiDurationMs) !== null && _l !== void 0 ? _l : 0,
                    discordSendMs: sendResult.durationMs,
                    mongoWriteMs: 0,
                    totalMs: Math.max(0, Date.now() - requestReceivedAt),
                    retryCount: (_m = genResult === null || genResult === void 0 ? void 0 : genResult.retryCount) !== null && _m !== void 0 ? _m : 0,
                    httpStatus: (_o = genResult === null || genResult === void 0 ? void 0 : genResult.httpStatus) !== null && _o !== void 0 ? _o : null,
                    errorCode: sendResult.errorCode,
                    emptyMetadata: (_p = genResult === null || genResult === void 0 ? void 0 : genResult.emptyMetadata) !== null && _p !== void 0 ? _p : null,
                });
                return;
            }
            let mongoWriteMs = (_q = genResult === null || genResult === void 0 ? void 0 : genResult.mongoWriteDurationMs) !== null && _q !== void 0 ? _q : 0;
            let finalOutcome = (_r = genResult === null || genResult === void 0 ? void 0 : genResult.outcome) !== null && _r !== void 0 ? _r : "ok";
            let finalFailureStage = (_s = genResult === null || genResult === void 0 ? void 0 : genResult.failureStage) !== null && _s !== void 0 ? _s : (mongoReadFailed
                ? "mongo_read"
                : discordFetchFailed
                    ? "discord_fetch"
                    : null);
            let finalErrorCode = (_t = genResult === null || genResult === void 0 ? void 0 : genResult.errorCode) !== null && _t !== void 0 ? _t : null;
            const shouldPersistTurn = !(0, generateSeraphinaConvoReply_1.isConvoFallbackReply)(seraphinaReply) &&
                !((_u = genResult === null || genResult === void 0 ? void 0 : genResult.isFallback) !== null && _u !== void 0 ? _u : false) &&
                !((_v = genResult === null || genResult === void 0 ? void 0 : genResult.memoryPersisted) !== null && _v !== void 0 ? _v : false);
            if (shouldPersistTurn) {
                const writeStart = Date.now();
                try {
                    yield (0, chatMemoryUtils_1.appendChatMemoryTurn)(effectiveUserId, userMsg, seraphinaReply, (_w = genResult === null || genResult === void 0 ? void 0 : genResult.userTimeStamp) !== null && _w !== void 0 ? _w : userTimeStamp, Date.now(), chatMemoryUtils_1.CHAT_MEMORY_MAX_HISTORY);
                }
                catch (writeErr) {
                    finalOutcome = "delivered_memory_write_failed";
                    finalFailureStage = "mongo_write";
                    finalErrorCode =
                        typeof (writeErr === null || writeErr === void 0 ? void 0 : writeErr.code) === "string" ||
                            typeof (writeErr === null || writeErr === void 0 ? void 0 : writeErr.code) === "number"
                            ? String(writeErr.code)
                            : (writeErr === null || writeErr === void 0 ? void 0 : writeErr.name) || "MONGO_WRITE_ERROR";
                }
                finally {
                    mongoWriteMs = Math.max(0, Date.now() - writeStart);
                }
            }
            (0, conversationQueue_1.logConversationDiagnostics)({
                event: "seraphina_conversation",
                correlationId,
                conversationId: safeConversationId,
                source,
                outcome: finalOutcome,
                failureStage: finalFailureStage,
                queueWaitMs,
                mongoReadMs,
                geminiMs: (_x = genResult === null || genResult === void 0 ? void 0 : genResult.geminiDurationMs) !== null && _x !== void 0 ? _x : 0,
                discordSendMs: sendResult.durationMs,
                mongoWriteMs,
                totalMs: Math.max(0, Date.now() - requestReceivedAt),
                retryCount: (_y = genResult === null || genResult === void 0 ? void 0 : genResult.retryCount) !== null && _y !== void 0 ? _y : 0,
                httpStatus: (_z = genResult === null || genResult === void 0 ? void 0 : genResult.httpStatus) !== null && _z !== void 0 ? _z : null,
                errorCode: finalErrorCode,
                emptyMetadata: (_0 = genResult === null || genResult === void 0 ? void 0 : genResult.emptyMetadata) !== null && _0 !== void 0 ? _0 : null,
            });
            // Minecraft identities are username-based and unauthenticated: never enqueue cognition or persist long-term memories
            if (isMinecraftBridge) {
                return;
            }
            if (!(0, exports.shouldQueueCognition)(userMsg, seraphinaReply, isTrivial)) {
                return;
            }
            if (cognitionQueue_1.CognitionQueue.length >= 100) {
                console.warn("Cognition queue full, dropping job");
                return;
            }
            const speakerName = (0, exports.getSpeakerName)(message);
            const cognitionInteraction = (0, exports.buildCognitionInteraction)(speakerName, userMsg, seraphinaReply, channelContext);
            // push cognition in queue
            cognitionQueue_1.CognitionQueue.push({
                id: message.id ? `msg:${message.id}` : crypto_1.default.randomUUID(),
                userId: message.author.id,
                interaction: cognitionInteraction,
                createdAt: Date.now(),
            });
        }));
        if (enqueueResult.status === "overflow") {
            const busySend = yield safeSendChannelReply(channel, generateSeraphinaConvoReply_1.CONVO_BUSY_REPLY);
            (0, conversationQueue_1.logConversationDiagnostics)({
                event: "seraphina_conversation",
                correlationId,
                conversationId: safeConversationId,
                source,
                outcome: "queue_overflow",
                failureStage: "queue",
                queueWaitMs: 0,
                mongoReadMs: 0,
                geminiMs: 0,
                discordSendMs: busySend.durationMs,
                mongoWriteMs: 0,
                totalMs: Math.max(0, Date.now() - requestReceivedAt),
                retryCount: 0,
                httpStatus: null,
                errorCode: busySend.sent ? "QUEUE_OVERFLOW" : busySend.errorCode,
                emptyMetadata: null,
            });
        }
    }
    catch (err) {
        console.error("Error while talking to seraphina :", err);
    }
});
exports.default = execute;
