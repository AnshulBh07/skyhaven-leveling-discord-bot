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
const fs_1 = __importDefault(require("fs"));
const cognitionQueue_1 = require("../cognition/queues.ts/cognitionQueue");
const openai_1 = require("../cognition/utils/openai");
const qdrant_1 = require("../cognition/vector/qdrant");
const handleMinecraftAchievements_1 = __importDefault(require("../events/messageCreate/handleMinecraftAchievements"));
const handleSeraphinaTalk_1 = __importStar(require("../events/messageCreate/handleSeraphinaTalk"));
const handleToramQuery_1 = __importDefault(require("../events/messageCreate/handleToramQuery"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const configSchema_1 = __importDefault(require("../models/configSchema"));
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const configCache_1 = require("../utils/configCache");
const generateSeraphinaAchievementComment_1 = require("../utils/LLMUtils/generateSeraphinaAchievementComment");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const minecraftBridgeUtils_1 = require("../utils/minecraftBridgeUtils");
// CommonJS module export handles for handler-level spying without breaking real execution
const convoReplyModule = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");
const GUILD_ID = "940123225831120947";
const GUILD_B_ID = "940999999999999999";
const MC_CHANNEL_ID = "111111111111111111";
const GUILD_B_CHANNEL_ID = "111111111111111112";
const OTHER_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const GUILD_B_WEBHOOK_ID = "333333333333333334";
const OTHER_WEBHOOK_ID = "444444444444444444";
const BRIDGE_BOT_ID = "555555555555555555";
const OTHER_BOT_ID = "666666666666666666";
const SERAPHINA_BOT_ID = "777777777777777777";
const HUMAN_USER_ID = "888888888888888888";
const makeMcConfig = (overrides = {}) => (Object.assign({ enabled: true, channelID: MC_CHANNEL_ID, webhookID: WEBHOOK_ID, bridgeBotID: BRIDGE_BOT_ID, achievementCommentaryEnabled: true, achievementCommentaryProbability: 1, globalCooldownSeconds: 120, perPlayerCooldownSeconds: 600 }, overrides));
const setGuildMcConfig = (overrides = {}, guildId = GUILD_ID) => {
    (0, configCache_1.setCachedGuildConfig)(guildId, {
        serverID: guildId,
        moodConfig: { seraphinaMood: "serene" },
        minecraftConfig: makeMcConfig(overrides),
    });
};
const makeFakeClient = () => ({
    user: { id: SERAPHINA_BOT_ID, username: "Seraphina" },
});
const dispatchMessageCreate = (client, message) => __awaiter(void 0, void 0, void 0, function* () {
    yield Promise.all([
        (0, handleSeraphinaTalk_1.default)(client, message),
        (0, handleMinecraftAchievements_1.default)(client, message),
        (0, handleToramQuery_1.default)(client, message),
    ]);
});
const makeFakeMessage = (overrides = {}) => {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
    const recentMap = new Map();
    for (const m of [...(overrides.recentMessages || [])].reverse()) {
        recentMap.set(m.id, m);
    }
    return {
        id: (_a = overrides.id) !== null && _a !== void 0 ? _a : "msg_test_1",
        content: (_b = overrides.content) !== null && _b !== void 0 ? _b : "",
        guild: { id: (_c = overrides.guildId) !== null && _c !== void 0 ? _c : GUILD_ID },
        author: {
            id: (_d = overrides.authorId) !== null && _d !== void 0 ? _d : HUMAN_USER_ID,
            bot: (_e = overrides.authorBot) !== null && _e !== void 0 ? _e : false,
            username: (_f = overrides.username) !== null && _f !== void 0 ? _f : "DiscordPlayer",
            displayName: (_h = (_g = overrides.displayName) !== null && _g !== void 0 ? _g : overrides.username) !== null && _h !== void 0 ? _h : "DiscordPlayer",
        },
        member: overrides.webhookId
            ? null
            : {
                displayName: (_k = (_j = overrides.displayName) !== null && _j !== void 0 ? _j : overrides.username) !== null && _k !== void 0 ? _k : "DiscordPlayer",
            },
        webhookId: (_l = overrides.webhookId) !== null && _l !== void 0 ? _l : null,
        attachments: new Map(),
        embeds: (_m = overrides.embeds) !== null && _m !== void 0 ? _m : [],
        channel: {
            id: (_o = overrides.channelId) !== null && _o !== void 0 ? _o : MC_CHANNEL_ID,
            type: discord_js_1.ChannelType.GuildText,
            messages: {
                fetch: () => __awaiter(void 0, void 0, void 0, function* () { return recentMap; }),
            },
            send: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                if (overrides.onSend) {
                    yield overrides.onSend(payload);
                }
            }),
        },
    };
};
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    console.log("Starting Minecraft Integration Phase 2 Bridge & Achievement Tests...\n");
    const origFindOne = chatMemorySchema_1.default.findOne;
    const origFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origConfigFindOne = configSchema_1.default.findOne;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origGenerateContent = seraphinaPrompt_1.genAI.models.generateContent;
    const origReadFileSync = fs_1.default.readFileSync;
    const origMathRandom = Math.random;
    const origDateNow = Date.now;
    const origQueuePush = cognitionQueue_1.CognitionQueue.push;
    const origConvoReply = convoReplyModule.generateSeraphinaConvoReply;
    const origRetrieveMemories = retrieveMemoriesModule.retriveRelatedMemories;
    const origGenerateEmbedding = generateEmbeddingModule.generateEmbedding;
    const origSearchVector = qdrantModule.searchVector;
    const origQdrantSearch = qdrant_1.qdrant.search;
    const origQdrantUpsert = qdrant_1.qdrant.upsert;
    const origQdrantDelete = qdrant_1.qdrant.delete;
    const origExtractEpisodic = memoryExtractorsModule.extractEpisodicMemory;
    const origExtractSemantic = memoryExtractorsModule.extractSemanticMemory;
    const origExtractRelationship = memoryExtractorsModule.extractRelationshipMemory;
    const origExtractReflection = memoryExtractorsModule.extractReflectionMemory;
    const origOpenAiParse = openai_1.openai.responses.parse;
    const origEpiFind = episodicMemorySchema_1.default.find;
    const origSemFind = semanticMemorySchema_1.default.find;
    const origRelFindOne = relationshipStateSchema_1.default.findOne;
    const origRefFind = reflectiveMemorySchema_1.default.find;
    try {
        // ============================================================
        // 1. Identity Normalization, Isolation & Parsing Unit Tests
        // ============================================================
        {
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("Steve"), "steve");
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("[VIP] Steve"), "steve");
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("**[Mod] Alex_99**"), "alex_99");
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)(".BedrockGuy"), ".bedrockguy");
            // Reject malformed, empty, reserved, and self names
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)(""), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("   "), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("Minecraft"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("Server"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("Seraphina", "Seraphina"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("Not A Valid Name!"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("<@123456789012345678>"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.normalizeMinecraftPlayerName)("a".repeat(25)), null);
            const idGuildA = (0, minecraftBridgeUtils_1.buildMinecraftIdentity)(GUILD_ID, "steve");
            const idGuildB = (0, minecraftBridgeUtils_1.buildMinecraftIdentity)("999999999999999999", "steve");
            assert_1.default.strictEqual(idGuildA, `mc:${GUILD_ID}:name:steve`);
            assert_1.default.notStrictEqual(idGuildA, idGuildB, "Identities must be guild-scoped");
            assert_1.default.notStrictEqual(idGuildA, WEBHOOK_ID, "Must never equal webhook ID");
            assert_1.default.notStrictEqual(idGuildA, HUMAN_USER_ID, "Must never collide with Discord user ID");
            // Relayed player chat parsing
            const angle = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("<Steve> s! what is redstone?");
            assert_1.default.deepStrictEqual(angle, {
                playerName: "Steve",
                normalizedPlayerName: "steve",
                messageText: "s! what is redstone?",
            });
            const boldColon = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("**[VIP] Alex:** s! hi there");
            assert_1.default.deepStrictEqual(boldColon, {
                playerName: "Alex",
                normalizedPlayerName: "alex",
                messageText: "s! hi there",
            });
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("s! plain command"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("<Minecraft> s! hi"), null);
            // Direct message resolver: webhook format 1 (per-player username) & format 2 (shared webhook <Player>)
            const mc = makeMcConfig();
            const format1 = (0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! how do I brew potions?",
            }), mc, SERAPHINA_BOT_ID, "Seraphina");
            assert_1.default.strictEqual(format1 === null || format1 === void 0 ? void 0 : format1.actorId, `mc:${GUILD_ID}:name:steve`);
            assert_1.default.strictEqual(format1 === null || format1 === void 0 ? void 0 : format1.userMsg, "how do I brew potions?");
            const format2 = (0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "<Alex> s! where is the stronghold?",
            }), mc, SERAPHINA_BOT_ID, "Seraphina");
            assert_1.default.strictEqual(format2 === null || format2 === void 0 ? void 0 : format2.actorId, `mc:${GUILD_ID}:name:alex`);
            assert_1.default.strictEqual(format2 === null || format2 === void 0 ? void 0 : format2.userMsg, "where is the stronghold?");
            // Shared webhook without valid player identity must be rejected
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "s! anonymous command",
            }), mc, SERAPHINA_BOT_ID, "Seraphina"), null);
            console.log("✓ Test 1 passed: Minecraft player identity normalization, isolation, and dual-format parsing verified.");
        }
        // ============================================================
        // 2. Shared-Webhook Deduplication Isolation Tests
        // ============================================================
        {
            const now = Date.now();
            const steveMemory = [
                { role: "user", content: "hello", timeStamp: now - 10000 },
                { role: "model", content: "Hey Steve!", timeStamp: now - 9000 },
            ];
            const recentMsgs = [
                {
                    id: "m1",
                    author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
                    webhookId: WEBHOOK_ID,
                    content: "s! hello",
                    createdTimestamp: now - 10100,
                },
                {
                    id: "m2",
                    author: { id: SERAPHINA_BOT_ID, bot: true, username: "Seraphina" },
                    content: "Hey Steve!",
                    createdTimestamp: now - 8900,
                },
                {
                    id: "m3",
                    author: { id: WEBHOOK_ID, bot: true, username: "Alex" },
                    webhookId: WEBHOOK_ID,
                    content: "s! hello",
                    createdTimestamp: now - 5000,
                },
                {
                    id: "m4",
                    author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
                    webhookId: WEBHOOK_ID,
                    content: "s! next question",
                    createdTimestamp: now,
                },
            ];
            const currentMsg = {
                id: "m4",
                author: { id: WEBHOOK_ID, bot: true, username: "Steve" },
                webhookId: WEBHOOK_ID,
                content: "s! next question",
            };
            const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, SERAPHINA_BOT_ID, steveMemory);
            const formatted = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, SERAPHINA_BOT_ID);
            assert_1.default.strictEqual(deduped.length, 1, "Steve's turn must deduplicate against Steve's ChatMemory while preserving Alex's message on the same webhook");
            assert_1.default.strictEqual(deduped[0].id, "m3");
            assert_1.default.strictEqual(formatted, "Alex : hello");
            console.log("✓ Test 2 passed: Shared-webhook deduplication isolates different Minecraft players.");
        }
        // ============================================================
        // 3. Direct Routing & Memory/Cognition Safety Tests (handleSeraphinaTalk)
        // ============================================================
        {
            const client = makeFakeClient();
            setGuildMcConfig();
            const chatLookups = [];
            const chatWrites = [];
            const sentReplies = [];
            let embedCalls = 0;
            chatMemorySchema_1.default.findOne = (filter) => __awaiter(void 0, void 0, void 0, function* () {
                chatLookups.push(filter.userID);
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = (filter) => __awaiter(void 0, void 0, void 0, function* () {
                chatWrites.push(filter.userID);
                return { userID: filter.userID, messages: [] };
            });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                embedCalls++;
                return { embeddings: undefined };
            });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Diamonds are deep underground!" }); }),
            });
            // 3A: Normal Discord user in configured MC channel retains full Discord pipeline + cognition
            cognitionQueue_1.CognitionQueue.length = 0;
            chatLookups.length = 0;
            chatWrites.length = 0;
            sentReplies.length = 0;
            embedCalls = 0;
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                id: "human_1",
                channelId: MC_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                username: "HumanUser",
                content: "s! where do I find diamonds?",
                onSend: (p) => {
                    sentReplies.push(p.content);
                },
            }));
            assert_1.default.deepStrictEqual(chatLookups, [HUMAN_USER_ID]);
            assert_1.default.deepStrictEqual(chatWrites, [HUMAN_USER_ID]);
            assert_1.default.strictEqual(embedCalls, 1, "Normal Discord user must retain semantic retrieval");
            assert_1.default.strictEqual(sentReplies.length, 1);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 1, "Normal Discord user must still enqueue CognitionQueue");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue[0].userId, HUMAN_USER_ID);
            // 3B: Configured webhook (per-player username) uses isolated mc ChatMemory & NEVER enqueues cognition/embeddings
            cognitionQueue_1.CognitionQueue.length = 0;
            chatLookups.length = 0;
            chatWrites.length = 0;
            sentReplies.length = 0;
            embedCalls = 0;
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                id: "wh_steve_1",
                channelId: MC_CHANNEL_ID,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! where do I find diamonds?",
                onSend: (p) => {
                    sentReplies.push(p.content);
                },
            }));
            assert_1.default.deepStrictEqual(chatLookups, [`mc:${GUILD_ID}:name:steve`]);
            assert_1.default.deepStrictEqual(chatWrites, [`mc:${GUILD_ID}:name:steve`]);
            assert_1.default.strictEqual(embedCalls, 0, "Minecraft webhook must NOT invoke long-term retrieval/embeddings");
            assert_1.default.strictEqual(sentReplies.length, 1);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Minecraft webhook must NEVER enqueue CognitionQueue");
            // 3C: Configured bridge bot with valid relayed player chat works & bypasses cognition
            chatLookups.length = 0;
            chatWrites.length = 0;
            sentReplies.length = 0;
            embedCalls = 0;
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                id: "bot_alex_1",
                channelId: MC_CHANNEL_ID,
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                webhookId: null,
                username: "MCBridgeBot",
                content: "<Alex> s! any tips for the Nether?",
                onSend: (p) => {
                    sentReplies.push(p.content);
                },
            }));
            assert_1.default.deepStrictEqual(chatLookups, [`mc:${GUILD_ID}:name:alex`]);
            assert_1.default.deepStrictEqual(chatWrites, [`mc:${GUILD_ID}:name:alex`]);
            assert_1.default.strictEqual(embedCalls, 0);
            assert_1.default.strictEqual(sentReplies.length, 1);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0);
            // 3D: Rejections — unconfigured webhook, unconfigured bot, self, wrong channel, arbitrary bridge bot msg, achievement, disabled
            sentReplies.length = 0;
            chatLookups.length = 0;
            // Unconfigured webhook
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                authorId: OTHER_WEBHOOK_ID,
                authorBot: true,
                webhookId: OTHER_WEBHOOK_ID,
                username: "Steve",
                content: "s! hello",
                onSend: (p) => sentReplies.push(p.content),
            }));
            // Unconfigured bot
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                authorId: OTHER_BOT_ID,
                authorBot: true,
                username: "RandomBot",
                content: "<Steve> s! hello",
                onSend: (p) => sentReplies.push(p.content),
            }));
            // Seraphina's own message
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                username: "Seraphina",
                content: "s! echo loop test",
                onSend: (p) => sentReplies.push(p.content),
            }));
            // Configured webhook in wrong channel
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                channelId: OTHER_CHANNEL_ID,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! wrong channel",
                onSend: (p) => sentReplies.push(p.content),
            }));
            // Arbitrary bridge bot message (not relayed player s!)
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Steve has made the advancement [Stone Age]",
                onSend: (p) => sentReplies.push(p.content),
            }));
            // Disabled integration ignores configured webhook
            setGuildMcConfig({ enabled: false });
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! disabled test",
                onSend: (p) => sentReplies.push(p.content),
            }));
            assert_1.default.strictEqual(sentReplies.length, 0, "All unauthorized/disabled/wrong-channel/self messages must be ignored");
            assert_1.default.strictEqual(chatLookups.length, 0);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0);
            console.log("✓ Test 3 passed: Direct routing, rejections, and Minecraft memory/cognition isolation verified.");
        }
        // ============================================================
        // 4. Toram Query Protection (handleToramQuery)
        // ============================================================
        {
            setGuildMcConfig();
            const client = makeFakeClient();
            const toramReplies = [];
            fs_1.default.readFileSync = () => Buffer.from("%PDF-1.4 dummy");
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    text: "Mock Toram answer.",
                });
            });
            // Webhook & bot rejected
            yield (0, handleToramQuery_1.default)(client, makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                content: "t! garyou tensei",
                onSend: (p) => toramReplies.push(p.content),
            }));
            yield (0, handleToramQuery_1.default)(client, makeFakeMessage({
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "t! garyou tensei",
                onSend: (p) => toramReplies.push(p.content),
            }));
            assert_1.default.strictEqual(toramReplies.length, 0, "Bots and webhooks must not trigger t! Toram queries");
            // Normal human Discord user preserved
            yield (0, handleToramQuery_1.default)(client, makeFakeMessage({
                authorId: HUMAN_USER_ID,
                authorBot: false,
                content: "t! garyou tensei",
                onSend: (p) => toramReplies.push(p.content),
            }));
            assert_1.default.strictEqual(toramReplies.length, 1, "Normal Discord users must still trigger t! Toram queries");
            console.log("✓ Test 4 passed: handleToramQuery rejects bots/webhooks while preserving human users.");
        }
        // ============================================================
        // 5. Achievement Parsing, Sanitization & Cooldown Unit Tests
        // ============================================================
        {
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            // Supported canonical formats (plain text + embed)
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "Steve has made the advancement [Stone Age]",
            }), {
                playerName: "Steve",
                normalizedPlayerName: "steve",
                achievementTitle: "Stone Age",
                achievementType: "advancement",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "",
                embeds: [{ author: { name: "Alex has completed the challenge [How Did We Get Here?]" } }],
            }), {
                playerName: "Alex",
                normalizedPlayerName: "alex",
                achievementTitle: "How Did We Get Here?",
                achievementType: "challenge",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "🏆 **Alex** has reached the goal [Hired Help]",
            }), {
                playerName: "Alex",
                normalizedPlayerName: "alex",
                achievementTitle: "Hired Help",
                achievementType: "goal",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "Steve has just earned the achievement [Getting Wood]",
            }), {
                playerName: "Steve",
                normalizedPlayerName: "steve",
                achievementTitle: "Getting Wood",
                achievementType: "achievement",
            });
            // Unsupported events MUST be ignored
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "Steve joined the game" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "Steve left the game" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "Steve was blown up by Creeper" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "Steve defeated the Ender Dragon" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "Server has started" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "<Steve> Steve has made the advancement [Fake]" }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({ content: "s! Steve has made the advancement [Fake]" }), null);
            // Comment sanitization (<= 25 words, plain text, no mentions/s!/t!)
            assert_1.default.strictEqual((0, generateSeraphinaAchievementComment_1.sanitizeAchievementComment)("s! **Nice job** <@123456789012345678> <:fire:999> on Stone Age!"), "Nice job on Stone Age!");
            const longComment = Array.from({ length: 35 }, (_, i) => `word${i + 1}`).join(" ");
            assert_1.default.strictEqual((_a = (0, generateSeraphinaAchievementComment_1.sanitizeAchievementComment)(longComment)) === null || _a === void 0 ? void 0 : _a.split(/\s+/).length, 25);
            // Duplicate message ID guard
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.isDuplicateAchievementMessage)("dup_msg_1", 1000), false);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.isDuplicateAchievementMessage)("dup_msg_1", 2000), true);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.isDuplicateAchievementMessage)("dup_msg_1", 70000), false);
            // Cooldown & probability logic
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            // Probability skip does NOT consume cooldown
            const skipped = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "steve", 120, 600, 0.25, 1000, () => 0.9);
            assert_1.default.strictEqual(skipped.allowed, false);
            assert_1.default.strictEqual(skipped.reason, "probability_skipped");
            // Next call with passing RNG succeeds
            const reserved1 = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "steve", 120, 600, 0.25, 1001, () => 0.1);
            assert_1.default.strictEqual(reserved1.allowed, true);
            // Global cooldown blocks another player within 120s
            const blockedGlobal = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "alex", 120, 600, 1, 60000, () => 0);
            assert_1.default.strictEqual(blockedGlobal.allowed, false);
            assert_1.default.strictEqual(blockedGlobal.reason, "global_cooldown");
            // After global cooldown (150s), Alex allowed, Steve still blocked by 600s per-player cooldown
            const blockedPlayer = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "steve", 120, 600, 1, 150000, () => 0);
            assert_1.default.strictEqual(blockedPlayer.allowed, false);
            assert_1.default.strictEqual(blockedPlayer.reason, "player_cooldown");
            const allowedAlex = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "alex", 120, 600, 1, 150000, () => 0);
            assert_1.default.strictEqual(allowedAlex.allowed, true);
            // Rollback restores prior state cleanly
            allowedAlex.rollback();
            const allowedAlexRetry = (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(GUILD_ID, "alex", 120, 600, 1, 151000, () => 0);
            assert_1.default.strictEqual(allowedAlexRetry.allowed, true);
            console.log("✓ Test 5 passed: Achievement parser, sanitizer, duplicate guard, probability, and cooldown logic verified.");
        }
        // ============================================================
        // 6. End-to-End Achievement Handler Tests (Guards, Concurrency, Failure Rollback)
        // ============================================================
        {
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            cognitionQueue_1.CognitionQueue.length = 0;
            const client = makeFakeClient();
            const sentComments = [];
            let genCalls = 0;
            let chatReads = 0;
            let chatWrites = 0;
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                chatReads++;
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                chatWrites++;
                return null;
            });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                genCalls++;
                return { text: "Stone Age already? Careful not to punch a creeper." };
            });
            setGuildMcConfig({
                enabled: true,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 1,
                globalCooldownSeconds: 120,
                perPlayerCooldownSeconds: 600,
            });
            // Guards: webhook ignored, wrong bot ignored, wrong channel ignored, commentary disabled ignored, ordinary message ignored
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_wh",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                content: "Steve has made the advancement [Stone Age]",
                onSend: (p) => sentComments.push(p.content),
            }));
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_wrongbot",
                authorId: OTHER_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
                onSend: (p) => sentComments.push(p.content),
            }));
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_wrongchan",
                channelId: OTHER_CHANNEL_ID,
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
                onSend: (p) => sentComments.push(p.content),
            }));
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_death",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve fell from a high place",
                onSend: (p) => sentComments.push(p.content),
            }));
            setGuildMcConfig({ achievementCommentaryEnabled: false });
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_disabled",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
                onSend: (p) => sentComments.push(p.content),
            }));
            assert_1.default.strictEqual(sentComments.length, 0);
            assert_1.default.strictEqual(genCalls, 0);
            // Re-enable with probability = 1
            setGuildMcConfig({
                enabled: true,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 1,
            });
            // Concurrent events cannot bypass cooldown!
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                genCalls++;
                yield new Promise((r) => setTimeout(r, 25));
                return { text: "Bold move unlocking Stone Age!" };
            });
            yield Promise.all([
                (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                    id: "ach_concurrent_1",
                    authorId: BRIDGE_BOT_ID,
                    authorBot: true,
                    content: "Steve has made the advancement [Stone Age]",
                    onSend: (p) => sentComments.push(p.content),
                })),
                (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                    id: "ach_concurrent_2",
                    authorId: BRIDGE_BOT_ID,
                    authorBot: true,
                    content: "Alex has completed the challenge [Return to Sender]",
                    onSend: (p) => sentComments.push(p.content),
                })),
            ]);
            assert_1.default.strictEqual(genCalls, 1, "Concurrent achievement bursts must trigger at most 1 Gemini call");
            assert_1.default.strictEqual(sentComments.length, 1, "Concurrent achievement bursts must send at most 1 comment");
            assert_1.default.strictEqual(chatReads, 0, "Achievement commentary must perform 0 ChatMemory reads");
            assert_1.default.strictEqual(chatWrites, 0, "Achievement commentary must perform 0 ChatMemory writes");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Achievement commentary must never enqueue cognition");
            // Duplicate message ID ignored even after cooldown reset
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            genCalls = 0;
            sentComments.length = 0;
            setGuildMcConfig({
                globalCooldownSeconds: 0,
                perPlayerCooldownSeconds: 0,
                achievementCommentaryProbability: 1,
            });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                genCalls++;
                return { text: "Nice work!" };
            });
            const dupMsg = makeFakeMessage({
                id: "ach_dup_e2e",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has reached the goal [Hired Help]",
                onSend: (p) => sentComments.push(p.content),
            });
            yield (0, handleMinecraftAchievements_1.default)(client, dupMsg);
            yield (0, handleMinecraftAchievements_1.default)(client, dupMsg);
            assert_1.default.strictEqual(genCalls, 1, "Duplicate message ID must be processed only once");
            assert_1.default.strictEqual(sentComments.length, 1);
            // Generation failure rolls back cooldown safely and posts nothing
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            genCalls = 0;
            sentComments.length = 0;
            setGuildMcConfig({
                globalCooldownSeconds: 120,
                perPlayerCooldownSeconds: 600,
                achievementCommentaryProbability: 1,
            });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                genCalls++;
                throw new Error("Simulated Gemini failure");
            });
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_fail_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Diamonds!]",
                onSend: (p) => sentComments.push(p.content),
            }));
            assert_1.default.strictEqual(sentComments.length, 0, "Failed generation must send no fallback error comment");
            // Immediately following achievement succeeds because failed generation rolled back cooldown
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                genCalls++;
                return { text: "Shiny diamonds at last!" };
            });
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_recover_2",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Cover Me with Diamonds]",
                onSend: (p) => sentComments.push(p.content),
            }));
            assert_1.default.strictEqual(sentComments.length, 1, "Cooldown rollback after generation failure must allow next achievement");
            console.log("✓ Test 6 passed: handleMinecraftAchievements guards, concurrency, dedup, and failure rollback verified.");
        }
        // ============================================================
        // 7. Phase 2 Hardening Regression Tests
        // ============================================================
        {
            const client = makeFakeClient();
            const mc = makeMcConfig();
            // 7A: Plain "Word: s!" system messages are rejected while explicit player formats still work
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("Notice: s! is enabled"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("Tip: s! help"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("Usage: s! <question>"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Notice: s! is enabled",
            }), mc, SERAPHINA_BOT_ID, "Seraphina"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "Tip: s! help",
            }), mc, SERAPHINA_BOT_ID, "Seraphina"), null);
            // Explicit supported formats still accepted
            assert_1.default.strictEqual((_b = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("Steve » s! hello")) === null || _b === void 0 ? void 0 : _b.normalizedPlayerName, "steve");
            assert_1.default.strictEqual((_c = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("**Steve:** s! hello")) === null || _c === void 0 ? void 0 : _c.normalizedPlayerName, "steve");
            assert_1.default.strictEqual((_d = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("**Steve**: s! hello")) === null || _d === void 0 ? void 0 : _d.normalizedPlayerName, "steve");
            assert_1.default.strictEqual((_e = (0, minecraftBridgeUtils_1.parseRelayedPlayerChat)("<Steve> s! hello")) === null || _e === void 0 ? void 0 : _e.normalizedPlayerName, "steve");
            // 7B: Empty Minecraft commands are rejected across webhook and bridge bot
            for (const emptyPayload of [
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!" },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!   " },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!" },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!   " },
                { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> S!   " },
            ]) {
                assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(makeFakeMessage({
                    authorId: emptyPayload.authorId,
                    authorBot: true,
                    webhookId: emptyPayload.webhookId,
                    username: emptyPayload.username,
                    content: emptyPayload.content,
                }), mc, SERAPHINA_BOT_ID, "Seraphina"), null, `Empty Minecraft command "${emptyPayload.content}" must be rejected`);
            }
            // 7C: Bracket-prefixed and relayed player chat cannot spoof achievements; legitimate bracketed advancements still pass
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "[Steve] Alex has made the advancement [Fake]",
            }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "🏆 [Steve] Alex has made the advancement [Fake]",
            }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "[VIP] Steve has made the advancement [Fake]",
            }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "**Steve:** Alex has made the advancement [Fake]",
            }), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "Steve » Alex has made the advancement [Fake]",
            }), null);
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftAchievement)({
                content: "Steve has made the advancement [Stone Age]",
            }), {
                playerName: "Steve",
                normalizedPlayerName: "steve",
                achievementTitle: "Stone Age",
                achievementType: "advancement",
            });
            // 7D: Global cooldown map stays bounded (<= 500 entries)
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            for (let i = 0; i < 550; i++) {
                (0, minecraftBridgeUtils_1.tryReserveAchievementCooldown)(`guild_bound_${i}`, "steve", 120, 600, 1, 10000 + i, () => 0);
            }
            assert_1.default.ok((0, minecraftBridgeUtils_1.getAchievementRuntimeStateSizes)().globalCooldowns <= 500, "globalAchievementCooldowns must stay bounded at <= 500 entries");
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            // 7E: Direct Minecraft reply prefix sanitization (Minecraft only; normal Discord replies unchanged)
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.sanitizeMinecraftDirectReply)("s! hello there"), "hello there");
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.sanitizeMinecraftDirectReply)("T! check this"), "check this");
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.sanitizeMinecraftDirectReply)("Normal reply"), "Normal reply");
            setGuildMcConfig();
            const mcSent = [];
            const humanSent = [];
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () { return null; });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () { return ({ userID: "any", messages: [] }); });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () { return ({ embeddings: undefined }); });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "s! is my command prefix." }); }),
            });
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                id: "mc_sanitize_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: "s! what is your prefix?",
                onSend: (p) => mcSent.push(p.content),
            }));
            assert_1.default.deepStrictEqual(mcSent, ["is my command prefix."], "Minecraft direct reply must strip accidental leading s!/t! prefix");
            cognitionQueue_1.CognitionQueue.length = 0;
            yield (0, handleSeraphinaTalk_1.default)(client, makeFakeMessage({
                id: "human_unsanitized_1",
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "Alice",
                content: "s! what is your prefix?",
                onSend: (p) => humanSent.push(p.content),
            }));
            assert_1.default.deepStrictEqual(humanSent, ["s! is my command prefix."], "Normal Discord replies must remain unchanged");
            // 7F: channel.send() failure in handleMinecraftAchievements rolls back cooldown cleanly
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            setGuildMcConfig({
                enabled: true,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 1,
                globalCooldownSeconds: 120,
                perPlayerCooldownSeconds: 600,
            });
            const sendRecoveryComments = [];
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    text: "Nice achievement!",
                });
            });
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_send_fail_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
                onSend: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Simulated Discord send error");
                }),
            }));
            // Next achievement immediately succeeds because send failure rolled back cooldown
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_send_recover_2",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Getting an Upgrade]",
                onSend: (p) => sendRecoveryComments.push(p.content),
            }));
            assert_1.default.strictEqual(sendRecoveryComments.length, 1, "Cooldown rollback after channel.send() failure must allow next achievement");
            // 7G: Seraphina self-message guard in handleToramQuery
            const toramSelfReplies = [];
            fs_1.default.readFileSync = () => Buffer.from("%PDF-1.4 dummy");
            yield (0, handleToramQuery_1.default)(client, makeFakeMessage({
                id: "toram_self_1",
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                content: "t! garyou tensei",
                onSend: (p) => toramSelfReplies.push(p.content),
            }));
            assert_1.default.strictEqual(toramSelfReplies.length, 0, "handleToramQuery must ignore Seraphina's own messages");
            // 7H: Embed-only achievement handling through actual handleMinecraftAchievements event handler
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            const embedAchievementReplies = [];
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    text: "Returning fire like a pro, Alex!",
                });
            });
            yield (0, handleMinecraftAchievements_1.default)(client, makeFakeMessage({
                id: "ach_embed_e2e_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "",
                embeds: [
                    {
                        author: {
                            name: "Alex has completed the challenge [Return to Sender]",
                        },
                    },
                ],
                onSend: (p) => embedAchievementReplies.push(p.content),
            }));
            assert_1.default.deepStrictEqual(embedAchievementReplies, ["Returning fire like a pro, Alex!"], "Embed-only achievement must be handled end-to-end by handleMinecraftAchievements");
            console.log("✓ Test 7 passed: All Phase 2 hardening regression assertions verified.");
        }
        // ============================================================
        // 8. Offline End-to-End Handler Integration Suite (Concurrent Dispatch)
        // ============================================================
        {
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            cognitionQueue_1.CognitionQueue.length = 0;
            const client = makeFakeClient();
            const guildConfigStore = new Map();
            const setE2EGuildConfig = (overrides = {}, guildId = GUILD_ID) => {
                const cfg = {
                    serverID: guildId,
                    moodConfig: { seraphinaMood: "serene" },
                    minecraftConfig: makeMcConfig(overrides),
                };
                guildConfigStore.set(guildId, cfg);
                (0, configCache_1.setCachedGuildConfig)(guildId, cfg);
            };
            configSchema_1.default.findOne = (filter) => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () { var _a; return (_a = guildConfigStore.get(filter === null || filter === void 0 ? void 0 : filter.serverID)) !== null && _a !== void 0 ? _a : null; }),
            });
            setE2EGuildConfig({
                enabled: true,
                channelID: MC_CHANNEL_ID,
                webhookID: WEBHOOK_ID,
                bridgeBotID: BRIDGE_BOT_ID,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 1,
                globalCooldownSeconds: 120,
                perPlayerCooldownSeconds: 600,
            });
            setE2EGuildConfig({
                enabled: true,
                channelID: GUILD_B_CHANNEL_ID,
                webhookID: GUILD_B_WEBHOOK_ID,
                bridgeBotID: BRIDGE_BOT_ID,
                achievementCommentaryEnabled: false,
            }, GUILD_B_ID);
            // In-memory ChatMemory store so multi-turn identity isolation is verified end-to-end
            const chatStore = new Map();
            const sentDeliveries = [];
            const convoCalls = [];
            const chatHistorySnapshots = [];
            const queuePushCalls = [];
            const retrieveCalls = [];
            const embeddingUtilCalls = [];
            const embedApiCalls = [];
            const searchVectorCalls = [];
            const qdrantSearchCalls = [];
            let qdrantWriteCalls = 0;
            let extractorCalls = 0;
            let openAiCalls = 0;
            let achievementGenCalls = 0;
            const resetIsolationCounters = () => {
                queuePushCalls.length = 0;
                retrieveCalls.length = 0;
                embeddingUtilCalls.length = 0;
                embedApiCalls.length = 0;
                searchVectorCalls.length = 0;
                qdrantSearchCalls.length = 0;
                qdrantWriteCalls = 0;
                extractorCalls = 0;
                openAiCalls = 0;
            };
            chatMemorySchema_1.default.findOne = (filter) => __awaiter(void 0, void 0, void 0, function* () {
                const doc = chatStore.get(filter.userID);
                return doc
                    ? { userID: doc.userID, messages: doc.messages.map((m) => (Object.assign({}, m))) }
                    : null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = (filter, update) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c, _d, _e, _f;
                const existing = (_a = chatStore.get(filter.userID)) !== null && _a !== void 0 ? _a : {
                    userID: filter.userID,
                    messages: [],
                };
                const pushed = (_d = (_c = (_b = update === null || update === void 0 ? void 0 : update.$push) === null || _b === void 0 ? void 0 : _b.messages) === null || _c === void 0 ? void 0 : _c.$each) !== null && _d !== void 0 ? _d : [];
                const slice = (_f = (_e = update === null || update === void 0 ? void 0 : update.$push) === null || _e === void 0 ? void 0 : _e.messages) === null || _f === void 0 ? void 0 : _f.$slice;
                const merged = [...existing.messages, ...pushed];
                const nextMessages = typeof slice === "number" && slice < 0 ? merged.slice(slice) : merged;
                const updated = { userID: filter.userID, messages: nextMessages };
                chatStore.set(filter.userID, updated);
                return updated;
            });
            // Spy on generateSeraphinaConvoReply while running its real implementation
            convoReplyModule.generateSeraphinaConvoReply = (mood, userId, userInput, memories, channelContext, existingMemory) => __awaiter(void 0, void 0, void 0, function* () {
                convoCalls.push({ userId, userInput });
                return origConvoReply(mood, userId, userInput, memories, channelContext, existingMemory);
            });
            // Spy on CognitionQueue.push and all retrieval / embedding / Qdrant / extractor boundaries
            cognitionQueue_1.CognitionQueue.push = (...items) => {
                queuePushCalls.push(...items);
                return origQueuePush.apply(cognitionQueue_1.CognitionQueue, items);
            };
            retrieveMemoriesModule.retriveRelatedMemories = (interaction, userId) => __awaiter(void 0, void 0, void 0, function* () {
                retrieveCalls.push({ query: interaction, userId });
                return origRetrieveMemories(interaction, userId);
            });
            generateEmbeddingModule.generateEmbedding = (text) => __awaiter(void 0, void 0, void 0, function* () {
                embeddingUtilCalls.push(text);
                return origGenerateEmbedding(text);
            });
            seraphinaPrompt_1.genAI.models.embedContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                var _a;
                embedApiCalls.push(String((_a = req === null || req === void 0 ? void 0 : req.contents) !== null && _a !== void 0 ? _a : ""));
                return { embeddings: [{ values: new Array(768).fill(0.25) }] };
            });
            qdrantModule.searchVector = (embed, userId, collectionName) => __awaiter(void 0, void 0, void 0, function* () {
                searchVectorCalls.push({ userId, collection: collectionName });
                return origSearchVector(embed, userId, collectionName);
            });
            qdrant_1.qdrant.search = (collection) => __awaiter(void 0, void 0, void 0, function* () {
                qdrantSearchCalls.push(collection);
                return [];
            });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () {
                qdrantWriteCalls++;
                return {};
            });
            qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                qdrantWriteCalls++;
                return {};
            });
            episodicMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
            semanticMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
            relationshipStateSchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
            reflectiveMemorySchema_1.default.find = () => ({
                sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
            });
            memoryExtractorsModule.extractEpisodicMemory = () => __awaiter(void 0, void 0, void 0, function* () {
                extractorCalls++;
                return undefined;
            });
            memoryExtractorsModule.extractSemanticMemory = () => __awaiter(void 0, void 0, void 0, function* () {
                extractorCalls++;
                return undefined;
            });
            memoryExtractorsModule.extractRelationshipMemory = () => __awaiter(void 0, void 0, void 0, function* () {
                extractorCalls++;
                return undefined;
            });
            memoryExtractorsModule.extractReflectionMemory = () => __awaiter(void 0, void 0, void 0, function* () {
                extractorCalls++;
                return undefined;
            });
            openai_1.openai.responses.parse = () => __awaiter(void 0, void 0, void 0, function* () {
                openAiCalls++;
                return { status: "completed", output_parsed: null };
            });
            seraphinaPrompt_1.genAI.chats.create = (opts) => ({
                sendMessage: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                    var _a;
                    const text = String((_a = payload === null || payload === void 0 ? void 0 : payload.message) !== null && _a !== void 0 ? _a : "");
                    chatHistorySnapshots.push({
                        userInput: text,
                        history: Array.isArray(opts === null || opts === void 0 ? void 0 : opts.history) ? opts.history : [],
                    });
                    return { text: `Deterministic reply for: ${text.split("\n").pop()}` };
                }),
            });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                achievementGenCalls++;
                return { text: "Well played out there!" };
            });
            fs_1.default.readFileSync = () => Buffer.from("%PDF-1.4 dummy");
            const sendMessageThroughHandlers = (overrides) => __awaiter(void 0, void 0, void 0, function* () {
                var _a;
                const channelId = (_a = overrides === null || overrides === void 0 ? void 0 : overrides.channelId) !== null && _a !== void 0 ? _a : MC_CHANNEL_ID;
                yield dispatchMessageCreate(client, makeFakeMessage(Object.assign(Object.assign({}, overrides), { channelId, onSend: (p) => {
                        sentDeliveries.push({ channelId, content: p.content });
                    } })));
            });
            // --- 8A: Direct-message routing through actual handlers ---
            // 1. Configured shared webhook: <Steve> s! Hello Seraphina
            resetIsolationCounters();
            yield sendMessageThroughHandlers({
                id: "e2e_wh_steve_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "<Steve> s! Hello Seraphina",
            });
            assert_1.default.strictEqual(convoCalls.length, 1);
            assert_1.default.deepStrictEqual(convoCalls[0], {
                userId: `mc:${GUILD_ID}:name:steve`,
                userInput: "Hello Seraphina",
            });
            assert_1.default.strictEqual(sentDeliveries.length, 1);
            assert_1.default.strictEqual(sentDeliveries[0].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(queuePushCalls.length, 0);
            assert_1.default.strictEqual(retrieveCalls.length, 0);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0);
            assert_1.default.strictEqual(embedApiCalls.length, 0);
            assert_1.default.strictEqual(searchVectorCalls.length, 0);
            assert_1.default.strictEqual(qdrantSearchCalls.length, 0);
            assert_1.default.strictEqual(qdrantWriteCalls, 0);
            assert_1.default.strictEqual(extractorCalls, 0);
            assert_1.default.strictEqual(openAiCalls, 0);
            // 2. Configured shared webhook: <Alex> s! How are you?
            resetIsolationCounters();
            yield sendMessageThroughHandlers({
                id: "e2e_wh_alex_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "<Alex> s! How are you?",
            });
            assert_1.default.strictEqual(convoCalls.length, 2);
            assert_1.default.deepStrictEqual(convoCalls[1], {
                userId: `mc:${GUILD_ID}:name:alex`,
                userInput: "How are you?",
            });
            assert_1.default.strictEqual(sentDeliveries.length, 2);
            assert_1.default.strictEqual(sentDeliveries[1].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(queuePushCalls.length, 0);
            assert_1.default.strictEqual(retrieveCalls.length, 0);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0);
            assert_1.default.strictEqual(searchVectorCalls.length, 0);
            assert_1.default.strictEqual(qdrantSearchCalls.length, 0);
            assert_1.default.strictEqual(extractorCalls, 0);
            // 3. Configured per-player webhook username: s! Hello
            resetIsolationCounters();
            yield sendMessageThroughHandlers({
                id: "e2e_wh_perplayer_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "MinerBob",
                content: "s! Hello",
            });
            assert_1.default.strictEqual(convoCalls.length, 3);
            assert_1.default.deepStrictEqual(convoCalls[2], {
                userId: `mc:${GUILD_ID}:name:minerbob`,
                userInput: "Hello",
            });
            assert_1.default.strictEqual(sentDeliveries.length, 3);
            assert_1.default.strictEqual(sentDeliveries[2].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(queuePushCalls.length, 0);
            assert_1.default.strictEqual(retrieveCalls.length, 0);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0);
            assert_1.default.strictEqual(searchVectorCalls.length, 0);
            assert_1.default.strictEqual(extractorCalls, 0);
            // 4. Configured bridge bot: <Steve> s! What is Minecraft?
            resetIsolationCounters();
            yield sendMessageThroughHandlers({
                id: "e2e_bot_steve_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                webhookId: null,
                username: "MCBridgeBot",
                content: "<Steve> s! What is Minecraft?",
            });
            assert_1.default.strictEqual(convoCalls.length, 4);
            assert_1.default.deepStrictEqual(convoCalls[3], {
                userId: `mc:${GUILD_ID}:name:steve`,
                userInput: "What is Minecraft?",
            });
            assert_1.default.strictEqual(sentDeliveries.length, 4);
            assert_1.default.strictEqual(sentDeliveries[3].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(queuePushCalls.length, 0);
            assert_1.default.strictEqual(retrieveCalls.length, 0);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0);
            assert_1.default.strictEqual(embedApiCalls.length, 0);
            assert_1.default.strictEqual(searchVectorCalls.length, 0);
            assert_1.default.strictEqual(qdrantSearchCalls.length, 0);
            assert_1.default.strictEqual(qdrantWriteCalls, 0);
            assert_1.default.strictEqual(extractorCalls, 0);
            assert_1.default.strictEqual(openAiCalls, 0);
            // 5. Configured bridge bot: Notice: s! is enabled + ordinary bridge announcements -> rejected
            const countBeforeReject = sentDeliveries.length;
            const convoBeforeReject = convoCalls.length;
            yield sendMessageThroughHandlers({
                id: "e2e_bot_notice_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Notice: s! is enabled",
            });
            yield sendMessageThroughHandlers({
                id: "e2e_bot_join_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Steve joined the game",
            });
            yield sendMessageThroughHandlers({
                id: "e2e_bot_started_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Server has started",
            });
            yield sendMessageThroughHandlers({
                id: "e2e_bot_chat_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "<Steve> hello everyone",
            });
            assert_1.default.strictEqual(sentDeliveries.length, countBeforeReject);
            assert_1.default.strictEqual(convoCalls.length, convoBeforeReject);
            assert_1.default.strictEqual(achievementGenCalls, 0);
            // 6. Normal Discord user in configured MC channel: s! Hello Seraphina (non-trivial -> full retrieval + cognition)
            resetIsolationCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            yield sendMessageThroughHandlers({
                id: "e2e_human_mc_1",
                channelId: MC_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "HumanUser",
                content: "s! Hello Seraphina",
            });
            assert_1.default.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
            assert_1.default.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(retrieveCalls.length, 1, "Normal Discord user must invoke retriveRelatedMemories");
            assert_1.default.strictEqual(retrieveCalls[0].userId, HUMAN_USER_ID);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 1, "Normal Discord user must invoke generateEmbedding");
            assert_1.default.strictEqual(embedApiCalls.length, 1);
            assert_1.default.strictEqual(searchVectorCalls.length, 2, "Normal Discord user must query episodic + semantic Qdrant collections");
            assert_1.default.strictEqual(qdrantSearchCalls.length, 2);
            assert_1.default.strictEqual(qdrantWriteCalls, 0, "No Qdrant writes occur during offline handler test");
            assert_1.default.strictEqual(queuePushCalls.length, 1, "Normal Discord user must enqueue CognitionQueue");
            assert_1.default.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);
            // 7. Normal Discord user outside MC channel: s! Hello (trivial greeting -> replies to OTHER_CHANNEL_ID)
            resetIsolationCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            yield sendMessageThroughHandlers({
                id: "e2e_human_other_1",
                channelId: OTHER_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "HumanUser",
                content: "s! Hello",
            });
            assert_1.default.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
            assert_1.default.strictEqual(convoCalls[convoCalls.length - 1].userInput, "Hello");
            assert_1.default.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, OTHER_CHANNEL_ID);
            assert_1.default.strictEqual(retrieveCalls.length, 0, "Trivial greeting preserves existing retrieval skip");
            assert_1.default.strictEqual(queuePushCalls.length, 0, "Trivial greeting preserves existing cognition skip");
            // Normal Discord user outside MC channel with non-trivial message -> full pipeline preserved
            resetIsolationCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            yield sendMessageThroughHandlers({
                id: "e2e_human_other_2",
                channelId: OTHER_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "HumanUser",
                content: "s! Tell me about redstone comparators",
            });
            assert_1.default.strictEqual(sentDeliveries[sentDeliveries.length - 1].channelId, OTHER_CHANNEL_ID);
            assert_1.default.strictEqual(retrieveCalls.length, 1);
            assert_1.default.strictEqual(searchVectorCalls.length, 2);
            assert_1.default.strictEqual(queuePushCalls.length, 1);
            assert_1.default.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);
            // --- 8B: Multi-turn shared-webhook identity isolation & cross-guild isolation ---
            chatHistorySnapshots.length = 0;
            yield sendMessageThroughHandlers({
                id: "e2e_wh_steve_2",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "<Steve> s! Remember my earlier questions?",
            });
            const steveSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
            const steveHistoryText = steveSnapshot.history
                .map((h) => { var _a, _b, _c; return (_c = (_b = (_a = h.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text) !== null && _c !== void 0 ? _c : ""; })
                .join(" | ");
            assert_1.default.ok(steveHistoryText.includes("Hello Seraphina"), "Steve must see Steve's prior turn");
            assert_1.default.ok(steveHistoryText.includes("What is Minecraft?"), "Steve must see Steve's bridge-bot turn");
            assert_1.default.ok(!steveHistoryText.includes("How are you?"), "Steve's history must never contain Alex's turns");
            yield sendMessageThroughHandlers({
                id: "e2e_wh_alex_2",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: "<Alex> s! What did I ask before?",
            });
            const alexSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
            const alexHistoryText = alexSnapshot.history
                .map((h) => { var _a, _b, _c; return (_c = (_b = (_a = h.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text) !== null && _c !== void 0 ? _c : ""; })
                .join(" | ");
            assert_1.default.ok(alexHistoryText.includes("How are you?"), "Alex must see Alex's prior turn");
            assert_1.default.ok(!alexHistoryText.includes("Hello Seraphina"), "Alex's history must never contain Steve's turns");
            // Different guild produces a distinct identity and empty isolated ChatMemory
            yield sendMessageThroughHandlers({
                id: "e2e_guildb_steve_1",
                guildId: GUILD_B_ID,
                channelId: GUILD_B_CHANNEL_ID,
                authorId: GUILD_B_WEBHOOK_ID,
                authorBot: true,
                webhookId: GUILD_B_WEBHOOK_ID,
                username: "Minecraft",
                content: "<Steve> s! Greetings from Guild B",
            });
            const guildBSteveSnapshot = chatHistorySnapshots[chatHistorySnapshots.length - 1];
            assert_1.default.strictEqual(guildBSteveSnapshot.history.length, 0, "Steve in Guild B must not inherit Guild A Steve history");
            assert_1.default.ok(chatStore.has(`mc:${GUILD_ID}:name:steve`));
            assert_1.default.ok(chatStore.has(`mc:${GUILD_ID}:name:alex`));
            assert_1.default.ok(chatStore.has(`mc:${GUILD_B_ID}:name:steve`));
            assert_1.default.ok(!chatStore.has(WEBHOOK_ID), "Webhook ID must never become a player identity");
            assert_1.default.ok(!chatStore.has(BRIDGE_BOT_ID), "Bridge bot ID must never become a player identity");
            assert_1.default.ok(!chatStore.has(GUILD_B_WEBHOOK_ID), "Guild B webhook ID must never become a player identity");
            // --- 8C: Complete Achievement Commentary Flow + Handler-Level Security Regressions ---
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            resetIsolationCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            sentDeliveries.length = 0;
            achievementGenCalls = 0;
            const chatStoreCountBeforeAch = chatStore.size;
            const convoCountBeforeAch = convoCalls.length;
            let fakeNow = 1000000;
            Date.now = () => fakeNow;
            // Probability gate respected through actual handleMinecraftAchievements
            setE2EGuildConfig({
                enabled: true,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 0.25,
                globalCooldownSeconds: 120,
                perPlayerCooldownSeconds: 600,
            });
            Math.random = () => 0.9; // above 0.25 -> skip without consuming cooldown
            yield sendMessageThroughHandlers({
                id: "e2e_ach_prob_skip",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 0, "Probability miss must not invoke Gemini");
            assert_1.default.strictEqual(sentDeliveries.length, 0);
            // 1) Advancement succeeds when RNG passes (proves skip did not consume cooldown)
            Math.random = () => 0.1;
            yield sendMessageThroughHandlers({
                id: "e2e_ach_advancement",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 1);
            assert_1.default.strictEqual(sentDeliveries.length, 1);
            assert_1.default.strictEqual(sentDeliveries[0].channelId, MC_CHANNEL_ID);
            // Global cooldown blocks Alex at +60s (within 120s global cooldown)
            fakeNow += 60000;
            yield sendMessageThroughHandlers({
                id: "e2e_ach_global_blocked",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Alex has completed the challenge [How Did We Get Here?]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 1, "Global cooldown must block Alex within 120s");
            // Advance to +150s from start (past 120s global cooldown, still within Steve's 600s per-player cooldown)
            fakeNow += 90000;
            yield sendMessageThroughHandlers({
                id: "e2e_ach_player_blocked",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has reached the goal [Hired Help]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 1, "Per-player cooldown must block Steve within 600s");
            // 2) Challenge completed succeeds for Alex at +150s
            yield sendMessageThroughHandlers({
                id: "e2e_ach_challenge",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Alex has completed the challenge [How Did We Get Here?]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 2);
            assert_1.default.strictEqual(sentDeliveries.length, 2);
            // 3) Goal reached succeeds for Steve once both cooldowns expire (+650s after Alex, +800s after Steve)
            fakeNow += 650000;
            yield sendMessageThroughHandlers({
                id: "e2e_ach_goal",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has reached the goal [Hired Help]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 3);
            assert_1.default.strictEqual(sentDeliveries.length, 3);
            // 4) Achievement earned succeeds for Alex after global cooldown (+150s)
            fakeNow += 150000;
            yield sendMessageThroughHandlers({
                id: "e2e_ach_earned",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Alex has just earned the achievement [Getting Wood]",
            });
            assert_1.default.strictEqual(achievementGenCalls, 4);
            assert_1.default.strictEqual(sentDeliveries.length, 4);
            // Handler-level security regressions across all 3 handlers
            fakeNow += 700000; // clear all cooldowns so only security guards can reject
            const deliveriesBeforeSecurity = sentDeliveries.length;
            const achGenBeforeSecurity = achievementGenCalls;
            // Human user cannot trigger achievement commentary
            yield sendMessageThroughHandlers({
                id: "e2e_sec_human_ach",
                authorId: HUMAN_USER_ID,
                authorBot: false,
                content: "Steve has made the advancement [Stone Age]",
            });
            // Seraphina cannot trigger herself on achievement text
            yield sendMessageThroughHandlers({
                id: "e2e_sec_self_ach",
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
            });
            // Player chat spoofing achievements through bridge bot rejected
            for (const [idx, spoof] of [
                "<Steve> Alex has made the advancement [Fake]",
                "[Steve] Alex has made the advancement [Fake]",
                "**Steve:** Alex has made the advancement [Fake]",
                "Steve » Alex has made the advancement [Fake]",
            ].entries()) {
                yield sendMessageThroughHandlers({
                    id: `e2e_sec_spoof_${idx}`,
                    authorId: BRIDGE_BOT_ID,
                    authorBot: true,
                    content: spoof,
                });
            }
            // Empty s! commands rejected by handleSeraphinaTalk
            for (const [idx, payload] of [
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!" },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "s!   " },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> s!   " },
                { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> s!" },
            ].entries()) {
                yield sendMessageThroughHandlers({
                    id: `e2e_sec_empty_${idx}`,
                    authorId: payload.authorId,
                    authorBot: true,
                    webhookId: payload.webhookId,
                    username: payload.username,
                    content: payload.content,
                });
            }
            // t! commands from webhook and bridge bot rejected
            for (const [idx, payload] of [
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Steve", content: "t! garyou tensei" },
                { authorId: WEBHOOK_ID, webhookId: WEBHOOK_ID, username: "Minecraft", content: "<Steve> t! garyou tensei" },
                { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "t! garyou tensei" },
                { authorId: BRIDGE_BOT_ID, webhookId: null, username: "MCBridgeBot", content: "<Steve> t! garyou tensei" },
            ].entries()) {
                yield sendMessageThroughHandlers({
                    id: `e2e_sec_toram_${idx}`,
                    authorId: payload.authorId,
                    authorBot: true,
                    webhookId: payload.webhookId,
                    username: payload.username,
                    content: payload.content,
                });
            }
            // Disabled integration (enabled: false) rejects bridge-bot direct s! AND achievements even if achievementCommentaryEnabled is true
            setE2EGuildConfig({
                enabled: false,
                achievementCommentaryEnabled: true,
                achievementCommentaryProbability: 1,
            });
            yield sendMessageThroughHandlers({
                id: "e2e_sec_disabled_s",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "<Steve> s! are you disabled?",
            });
            yield sendMessageThroughHandlers({
                id: "e2e_sec_disabled_ach",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                content: "Steve has made the advancement [Stone Age]",
            });
            assert_1.default.strictEqual(sentDeliveries.length, deliveriesBeforeSecurity, "All security regression cases must be rejected");
            assert_1.default.strictEqual(achievementGenCalls, achGenBeforeSecurity);
            assert_1.default.strictEqual(convoCalls.length, convoCountBeforeAch);
            assert_1.default.strictEqual(chatStore.size, chatStoreCountBeforeAch);
            assert_1.default.strictEqual(queuePushCalls.length, 0);
            assert_1.default.strictEqual(retrieveCalls.length, 0);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0);
            assert_1.default.strictEqual(embedApiCalls.length, 0);
            assert_1.default.strictEqual(searchVectorCalls.length, 0);
            assert_1.default.strictEqual(qdrantSearchCalls.length, 0);
            assert_1.default.strictEqual(qdrantWriteCalls, 0);
            assert_1.default.strictEqual(extractorCalls, 0);
            assert_1.default.strictEqual(openAiCalls, 0);
            console.log("✓ Test 8 passed: Offline end-to-end multi-handler routing, identity isolation, cognition bypass, achievement flow, and security regressions verified.");
        }
    }
    finally {
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
        (0, configCache_1.invalidateGuildConfigCache)(GUILD_ID);
        (0, configCache_1.invalidateGuildConfigCache)(GUILD_B_ID);
        chatMemorySchema_1.default.findOne = origFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
        configSchema_1.default.findOne = origConfigFindOne;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        seraphinaPrompt_1.genAI.models.generateContent = origGenerateContent;
        fs_1.default.readFileSync = origReadFileSync;
        Math.random = origMathRandom;
        Date.now = origDateNow;
        cognitionQueue_1.CognitionQueue.push = origQueuePush;
        convoReplyModule.generateSeraphinaConvoReply = origConvoReply;
        retrieveMemoriesModule.retriveRelatedMemories = origRetrieveMemories;
        generateEmbeddingModule.generateEmbedding = origGenerateEmbedding;
        qdrantModule.searchVector = origSearchVector;
        qdrant_1.qdrant.search = origQdrantSearch;
        qdrant_1.qdrant.upsert = origQdrantUpsert;
        qdrant_1.qdrant.delete = origQdrantDelete;
        memoryExtractorsModule.extractEpisodicMemory = origExtractEpisodic;
        memoryExtractorsModule.extractSemanticMemory = origExtractSemantic;
        memoryExtractorsModule.extractRelationshipMemory = origExtractRelationship;
        memoryExtractorsModule.extractReflectionMemory = origExtractReflection;
        openai_1.openai.responses.parse = origOpenAiParse;
        episodicMemorySchema_1.default.find = origEpiFind;
        semanticMemorySchema_1.default.find = origSemFind;
        relationshipStateSchema_1.default.findOne = origRelFindOne;
        reflectiveMemorySchema_1.default.find = origRefFind;
    }
    console.log("\nAll Minecraft Integration Phase 2 Bridge & Achievement Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("Minecraft Phase 2 tests failed:", err);
    process.exit(1);
});
