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
const openai_1 = require("../cognition/utils/openai");
const qdrant_1 = require("../cognition/vector/qdrant");
const handleMessageEvents_1 = __importDefault(require("../events/messageCreate/handleMessageEvents"));
const handleMinecraftAchievements_1 = __importDefault(require("../events/messageCreate/handleMinecraftAchievements"));
const handleMinecraftTranslation_1 = __importDefault(require("../events/messageCreate/handleMinecraftTranslation"));
const handleSeraphinaTalk_1 = __importStar(require("../events/messageCreate/handleSeraphinaTalk"));
const handleToramQuery_1 = __importDefault(require("../events/messageCreate/handleToramQuery"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const configSchema_1 = __importDefault(require("../models/configSchema"));
const userSchema_1 = __importDefault(require("../models/userSchema"));
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const configCache_1 = require("../utils/configCache");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const minecraftBridgeUtils_1 = require("../utils/minecraftBridgeUtils");
const convoReplyModule = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");
const GUILD_ID = "940123225831120947";
const WRONG_GUILD_ID = "940888888888888888";
const MC_CHANNEL_ID = "111111111111111111";
const WRONG_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const WRONG_WEBHOOK_ID = "444444444444444444";
const UNRELATED_WEBHOOK_ID = "444444444444444445";
const BRIDGE_BOT_ID = "555555555555555555";
const UNRELATED_BOT_ID = "666666666666666666";
const SERAPHINA_BOT_ID = "777777777777777777";
const HUMAN_USER_ID = "888888888888888888";
const makeMcConfig = (overrides = {}) => (Object.assign({ enabled: true, channelID: MC_CHANNEL_ID, webhookID: WEBHOOK_ID, bridgeBotID: BRIDGE_BOT_ID, achievementCommentaryEnabled: true, achievementCommentaryProbability: 1, globalCooldownSeconds: 120, perPlayerCooldownSeconds: 600 }, overrides));
/**
 * Constructs a real offline discord.js Client with cached Guild & TextChannel
 * structures and builds real `discord.js` Message instances from Discord API v10
 * MESSAGE_CREATE gateway payloads. Never connects to Discord or performs network I/O.
 */
const createOfflineDiscordHarness = () => {
    const client = new discord_js_1.Client({
        intents: [
            discord_js_1.IntentsBitField.Flags.Guilds,
            discord_js_1.IntentsBitField.Flags.GuildMessages,
            discord_js_1.IntentsBitField.Flags.MessageContent,
        ],
    });
    const sentMessages = [];
    const recentByChannel = new Map();
    // Attach ClientUser without logging in
    const rawSelf = {
        id: SERAPHINA_BOT_ID,
        username: "Seraphina",
        discriminator: "0",
        bot: true,
        avatar: null,
    };
    client.user = new discord_js_1.ClientUser(client, rawSelf);
    client.users._add(rawSelf, true);
    const registerGuildAndChannels = (guildId, channelIds) => {
        const guild = client.guilds._add({
            id: guildId,
            name: `TestGuild-${guildId}`,
            owner_id: HUMAN_USER_ID,
            roles: [],
            emojis: [],
            features: [],
        });
        for (const channelId of channelIds) {
            const channel = client.channels._add({
                id: channelId,
                type: discord_js_1.ChannelType.GuildText,
                guild_id: guildId,
                name: `channel-${channelId}`,
            }, guild);
            // Stub channel.send and channel.messages.fetch so zero Discord API calls occur
            channel.send = (payload) => __awaiter(void 0, void 0, void 0, function* () {
                sentMessages.push({ channelId, payload });
                return payload;
            });
            channel.messages.fetch = () => __awaiter(void 0, void 0, void 0, function* () {
                const list = recentByChannel.get(channelId) || [];
                const col = new discord_js_1.Collection();
                for (const msg of [...list].reverse()) {
                    col.set(msg.id, msg);
                }
                return col;
            });
        }
    };
    registerGuildAndChannels(GUILD_ID, [MC_CHANNEL_ID, WRONG_CHANNEL_ID]);
    registerGuildAndChannels(WRONG_GUILD_ID, [MC_CHANNEL_ID, WRONG_CHANNEL_ID]);
    const buildRealMessage = (options) => {
        var _a, _b, _c, _d, _e, _f;
        const guildId = (_a = options.guildId) !== null && _a !== void 0 ? _a : GUILD_ID;
        const channelId = (_b = options.channelId) !== null && _b !== void 0 ? _b : MC_CHANNEL_ID;
        const webhookId = options.webhookId !== undefined ? options.webhookId : WEBHOOK_ID;
        const username = options.username !== undefined ? options.username : "Mingyue";
        const authorId = (_d = (_c = options.authorId) !== null && _c !== void 0 ? _c : webhookId) !== null && _d !== void 0 ? _d : HUMAN_USER_ID;
        const authorBot = options.authorBot !== undefined ? options.authorBot : Boolean(webhookId);
        const rawGatewayPayload = {
            id: options.id,
            type: 0, // MessageType.Default
            content: options.content,
            channel_id: channelId,
            guild_id: guildId,
            author: {
                id: authorId,
                username,
                avatar: null,
                discriminator: (_e = options.discriminator) !== null && _e !== void 0 ? _e : (webhookId ? "0000" : "0"),
                public_flags: 0,
                bot: authorBot,
            },
            attachments: [],
            embeds: [],
            mentions: [],
            mention_roles: [],
            pinned: false,
            mention_everyone: false,
            tts: false,
            timestamp: new Date().toISOString(),
            edited_timestamp: null,
            flags: 0,
            components: [],
        };
        if (webhookId !== null) {
            rawGatewayPayload.webhook_id = webhookId;
        }
        const msg = new discord_js_1.Message(client, rawGatewayPayload);
        // Ensure Message resolves to the intended guild's channel when testing cross-guild scenarios
        const targetGuild = client.guilds.cache.get(guildId);
        if (targetGuild && ((_f = msg.guild) === null || _f === void 0 ? void 0 : _f.id) !== guildId) {
            Object.defineProperty(msg, "guild", { value: targetGuild });
        }
        return msg;
    };
    return {
        client,
        sentMessages,
        recentByChannel,
        buildRealMessage,
        destroy: () => {
            client.destroy();
        },
    };
};
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting Realistic discord.js Minecraft Webhook Recognition & Integration Tests...\n");
    const harness = createOfflineDiscordHarness();
    let passedCases = 0;
    const origFindOne = chatMemorySchema_1.default.findOne;
    const origFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origConfigFindOne = configSchema_1.default.findOne;
    const origUserFindOne = userSchema_1.default.findOne;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origGenerateContent = seraphinaPrompt_1.genAI.models.generateContent;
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
    const origEpiCreate = episodicMemorySchema_1.default.create;
    const origSemFind = semanticMemorySchema_1.default.find;
    const origSemCreate = semanticMemorySchema_1.default.create;
    const origRelFindOne = relationshipStateSchema_1.default.findOne;
    const origRelCreate = relationshipStateSchema_1.default.create;
    const origRefFind = reflectiveMemorySchema_1.default.find;
    const origRefCreate = reflectiveMemorySchema_1.default.create;
    try {
        // ============================================================
        // 0. Verify Realistic discord.js Message Fixture Characteristics
        // ============================================================
        {
            const sample = harness.buildRealMessage({
                id: "1312345678901234501",
                username: "Mingyue",
                content: "s! hello",
            });
            assert_1.default.strictEqual(sample instanceof discord_js_1.Message, true, "Fixture must be a real discord.js Message");
            assert_1.default.strictEqual(sample.author instanceof discord_js_1.User, true, "Author must be a real discord.js User");
            assert_1.default.strictEqual(sample.author.bot, true, "Webhook author.bot must be true");
            assert_1.default.strictEqual(sample.author.username, "Mingyue");
            assert_1.default.strictEqual(sample.author.discriminator, "0000");
            assert_1.default.strictEqual(sample.webhookId, WEBHOOK_ID);
            assert_1.default.strictEqual(sample.guildId, GUILD_ID);
            assert_1.default.strictEqual(sample.channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(sample.channel.type, discord_js_1.ChannelType.GuildText);
            assert_1.default.strictEqual(sample.member, null, "Webhook messages must have member === null");
            assert_1.default.strictEqual(sample.partial, false);
            assert_1.default.strictEqual(sample.content, "s! hello");
            // Unit-level dedicated recognition verification
            const mcConfig = makeMcConfig();
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.isConfiguredMinecraftWebhookMessage)(sample, mcConfig, GUILD_ID, SERAPHINA_BOT_ID), true);
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.resolveConfiguredMinecraftWebhookMessage)(sample, mcConfig, SERAPHINA_BOT_ID, "Seraphina", GUILD_ID), {
                playerName: "Mingyue",
                normalizedPlayerName: "mingyue",
                messageText: "s! hello",
                sourceType: "webhook",
            });
            // Spoofing prevention: Mingyue sending "<Alex> s! hello" cannot impersonate Alex
            const spoofMsg = harness.buildRealMessage({
                id: "1312345678901234502",
                username: "Mingyue",
                content: "<Alex> s! hello",
            });
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(spoofMsg, mcConfig, SERAPHINA_BOT_ID, "Seraphina", GUILD_ID), null);
            // Channel deduplication/formatting attributes Mingyue instead of content prefix
            const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)([
                {
                    id: "wh_spoof_ctx",
                    author: { id: WEBHOOK_ID, bot: true, username: "Mingyue" },
                    webhookId: WEBHOOK_ID,
                    content: "<Alex> hello there",
                },
            ], {
                id: "wh_current",
                author: { id: WEBHOOK_ID, bot: true, username: "Alex" },
                webhookId: WEBHOOK_ID,
                content: "s! what did they say?",
            }, SERAPHINA_BOT_ID, []);
            assert_1.default.strictEqual((0, handleSeraphinaTalk_1.formatChannelContext)(deduped, SERAPHINA_BOT_ID), "Mingyue : <Alex> hello there");
            // Bot-self username "Seraphina" rejected even with relayed syntax
            const selfNamedWebhook = harness.buildRealMessage({
                id: "1312345678901234503",
                username: "Seraphina",
                content: "<Steve> s! hello",
            });
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(selfNamedWebhook, mcConfig, SERAPHINA_BOT_ID, "Seraphina", GUILD_ID), null);
            // Wrong guild rejected directly in helper
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftDirectMessage)(sample, mcConfig, SERAPHINA_BOT_ID, "Seraphina", WRONG_GUILD_ID), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.resolveMinecraftTranslationMessage)(harness.buildRealMessage({
                id: "1312345678901234504",
                username: "Mingyue",
                content: 'tl! ja "Hello everyone!"',
            }), mcConfig, SERAPHINA_BOT_ID, "Seraphina", WRONG_GUILD_ID), null);
            console.log("✓ Fixture & unit verification passed (real discord.js Message instance).");
        }
        // ============================================================
        // Shared Offline Handler Harness & Zero-Cognition Spies
        // ============================================================
        const guildConfigStore = new Map();
        const registerGuildConfig = (guildId, mcOverrides) => {
            const cfg = {
                serverID: guildId,
                levelConfig: {
                    ignoredChannels: [],
                    notificationChannelID: "",
                    xpCooldown: 5000,
                    levelRoles: [],
                    xpFromAttachments: true,
                    xpFromEmbeds: true,
                    xpFromEmojis: true,
                    xpFromStickers: true,
                    xpFromText: true,
                },
                moodConfig: { seraphinaMood: "serene" },
                minecraftConfig: makeMcConfig(mcOverrides),
            };
            guildConfigStore.set(guildId, cfg);
            (0, configCache_1.setCachedGuildConfig)(guildId, cfg);
        };
        registerGuildConfig(GUILD_ID, {
            enabled: true,
            channelID: MC_CHANNEL_ID,
            webhookID: WEBHOOK_ID,
            bridgeBotID: BRIDGE_BOT_ID,
            achievementCommentaryEnabled: true,
            achievementCommentaryProbability: 1,
            globalCooldownSeconds: 0,
            perPlayerCooldownSeconds: 0,
        });
        registerGuildConfig(WRONG_GUILD_ID, {
            enabled: false,
            channelID: "",
            webhookID: "",
            bridgeBotID: "",
            achievementCommentaryEnabled: false,
        });
        configSchema_1.default.findOne = (filter) => ({
            lean: () => __awaiter(void 0, void 0, void 0, function* () { var _a; return (_a = guildConfigStore.get(filter === null || filter === void 0 ? void 0 : filter.serverID)) !== null && _a !== void 0 ? _a : null; }),
        });
        let userLevelLookups = 0;
        userSchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
            userLevelLookups++;
            return null;
        });
        const chatStore = new Map();
        const convoCalls = [];
        const historySnapshots = [];
        const queuePushCalls = [];
        const retrieveCalls = [];
        const embeddingUtilCalls = [];
        const embedApiCalls = [];
        const searchVectorCalls = [];
        const qdrantSearchCalls = [];
        let qdrantWriteCalls = 0;
        let extractorCalls = 0;
        let longTermDbWrites = 0;
        let openAiCalls = 0;
        let generateContentCalls = 0;
        const resetCounters = () => {
            queuePushCalls.length = 0;
            retrieveCalls.length = 0;
            embeddingUtilCalls.length = 0;
            embedApiCalls.length = 0;
            searchVectorCalls.length = 0;
            qdrantSearchCalls.length = 0;
            qdrantWriteCalls = 0;
            extractorCalls = 0;
            longTermDbWrites = 0;
            openAiCalls = 0;
            userLevelLookups = 0;
        };
        const assertZeroLongTermCognition = (label) => {
            assert_1.default.strictEqual(queuePushCalls.length, 0, `${label}: must not push CognitionQueue`);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, `${label}: CognitionQueue must stay empty`);
            assert_1.default.strictEqual(retrieveCalls.length, 0, `${label}: must not invoke retriveRelatedMemories`);
            assert_1.default.strictEqual(embeddingUtilCalls.length, 0, `${label}: must not invoke generateEmbedding`);
            assert_1.default.strictEqual(embedApiCalls.length, 0, `${label}: must not invoke embedContent`);
            assert_1.default.strictEqual(searchVectorCalls.length, 0, `${label}: must not invoke searchVector`);
            assert_1.default.strictEqual(qdrantSearchCalls.length, 0, `${label}: must not query Qdrant`);
            assert_1.default.strictEqual(qdrantWriteCalls, 0, `${label}: must not write to Qdrant`);
            assert_1.default.strictEqual(extractorCalls, 0, `${label}: must not run memory extractors`);
            assert_1.default.strictEqual(longTermDbWrites, 0, `${label}: must not persist long-term memories`);
            assert_1.default.strictEqual(openAiCalls, 0, `${label}: must not call OpenAI`);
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
        let activeUserId = "";
        convoReplyModule.generateSeraphinaConvoReply = (mood, userId, userInput, memories, channelContext, existingMemory) => __awaiter(void 0, void 0, void 0, function* () {
            activeUserId = userId;
            convoCalls.push({ userId, userInput });
            return origConvoReply(mood, userId, userInput, memories, channelContext, existingMemory);
        });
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
            return { embeddings: [{ values: new Array(768).fill(0.1) }] };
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
        episodicMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
            longTermDbWrites++;
            return null;
        });
        semanticMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
        semanticMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
            longTermDbWrites++;
            return null;
        });
        relationshipStateSchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
        relationshipStateSchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
            longTermDbWrites++;
            return null;
        });
        reflectiveMemorySchema_1.default.find = () => ({
            sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
        });
        reflectiveMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
            longTermDbWrites++;
            return null;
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
                historySnapshots.push({
                    userId: activeUserId,
                    history: Array.isArray(opts === null || opts === void 0 ? void 0 : opts.history) ? opts.history : [],
                });
                const text = String((_a = payload === null || payload === void 0 ? void 0 : payload.message) !== null && _a !== void 0 ? _a : "");
                return { text: `Seraphina reply to: ${text.split("\n").pop()}` };
            }),
        });
        seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            generateContentCalls++;
            const prompt = String((_e = (_d = (_c = (_b = (_a = req === null || req === void 0 ? void 0 : req.contents) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.parts) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.text) !== null && _e !== void 0 ? _e : "");
            if (prompt.includes("ISO 639-1: ja")) {
                return { text: "みなさん、こんにちは！" };
            }
            return { text: "Nice advancement, Steve!" };
        });
        // Mirrors src/handlers/eventHandler.ts concurrent messageCreate dispatch across all 5 handlers
        const dispatchMessageCreate = (msg) => __awaiter(void 0, void 0, void 0, function* () {
            yield Promise.all([
                (0, handleMessageEvents_1.default)(harness.client, msg),
                (0, handleSeraphinaTalk_1.default)(harness.client, msg),
                (0, handleMinecraftTranslation_1.default)(harness.client, msg),
                (0, handleMinecraftAchievements_1.default)(harness.client, msg),
                (0, handleToramQuery_1.default)(harness.client, msg),
            ]);
        });
        // Case 1 & Case 4: Mingyue webhook (`author.bot === true`) sends `s! hello`
        {
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            const msg = harness.buildRealMessage({
                id: "1312345678901234510",
                username: "Mingyue",
                authorBot: true,
                content: "s! hello",
            });
            assert_1.default.strictEqual(msg.author.bot, true);
            yield dispatchMessageCreate(msg);
            assert_1.default.strictEqual(convoCalls.length, 1);
            assert_1.default.deepStrictEqual(convoCalls[0], {
                userId: `mc:${GUILD_ID}:name:mingyue`,
                userInput: "hello",
            });
            assert_1.default.strictEqual(harness.sentMessages.length, 1);
            assert_1.default.strictEqual(harness.sentMessages[0].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(userLevelLookups, 0, "Webhook must not trigger leveling XP");
            assertZeroLongTermCognition("Case 1/4: Mingyue s! hello");
            passedCases += 2;
            console.log("✓ Case 1 & 4 passed: Mingyue webhook (author.bot === true) s! hello accepted and routed.");
        }
        // Case 2: Alex webhook sends `s! hello` → accepted with separate player identity
        {
            resetCounters();
            const msg = harness.buildRealMessage({
                id: "1312345678901234511",
                username: "Alex",
                authorBot: true,
                content: "s! hello",
            });
            yield dispatchMessageCreate(msg);
            assert_1.default.strictEqual(convoCalls.length, 2);
            assert_1.default.deepStrictEqual(convoCalls[1], {
                userId: `mc:${GUILD_ID}:name:alex`,
                userInput: "hello",
            });
            assert_1.default.strictEqual(harness.sentMessages.length, 2);
            assertZeroLongTermCognition("Case 2: Alex s! hello");
            passedCases++;
            console.log("✓ Case 2 passed: Alex webhook s! hello accepted with distinct player identity.");
        }
        // Case 3: Configured webhook sends `tl! ja "Hello everyone!"` → accepted by translation routing
        {
            resetCounters();
            const convoBefore = convoCalls.length;
            const chatSizeBefore = chatStore.size;
            const msg = harness.buildRealMessage({
                id: "1312345678901234512",
                username: "Mingyue",
                authorBot: true,
                content: 'tl! ja "Hello everyone!"',
            });
            yield dispatchMessageCreate(msg);
            assert_1.default.strictEqual(generateContentCalls, 1);
            assert_1.default.strictEqual(convoCalls.length, convoBefore, "tl! must not invoke handleSeraphinaTalk");
            assert_1.default.strictEqual(chatStore.size, chatSizeBefore, "tl! must not touch ChatMemory");
            assert_1.default.strictEqual(harness.sentMessages.length, 3);
            assert_1.default.strictEqual(harness.sentMessages[2].payload.content, "みなさん、こんにちは！");
            assertZeroLongTermCognition('Case 3: webhook tl! ja "Hello everyone!"');
            passedCases++;
            console.log('✓ Case 3 passed: Configured webhook tl! ja "Hello everyone!" translated with zero memory/cognition.');
        }
        // Case 5: Wrong webhook ID → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234513",
                webhookId: WRONG_WEBHOOK_ID,
                username: "Mingyue",
                content: "s! hello",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234514",
                webhookId: WRONG_WEBHOOK_ID,
                username: "Mingyue",
                content: 'tl! ja "Hello everyone!"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 5: Wrong webhook ID");
            passedCases++;
            console.log("✓ Case 5 passed: Wrong webhook ID rejected.");
        }
        // Case 6: Wrong channel ID → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234515",
                channelId: WRONG_CHANNEL_ID,
                username: "Mingyue",
                content: "s! hello",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234516",
                channelId: WRONG_CHANNEL_ID,
                username: "Mingyue",
                content: 'tl! ja "Hello everyone!"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 6: Wrong channel ID");
            passedCases++;
            console.log("✓ Case 6 passed: Wrong channel ID rejected.");
        }
        // Case 7: Wrong guild ID → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234517",
                guildId: WRONG_GUILD_ID,
                username: "Mingyue",
                content: "s! hello",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234518",
                guildId: WRONG_GUILD_ID,
                username: "Mingyue",
                content: 'tl! ja "Hello everyone!"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 7: Wrong guild ID");
            passedCases++;
            console.log("✓ Case 7 passed: Wrong guild ID rejected.");
        }
        // Case 8: Unrelated webhook → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234519",
                webhookId: UNRELATED_WEBHOOK_ID,
                authorId: UNRELATED_WEBHOOK_ID,
                username: "GitHubWebhook",
                content: "s! hello",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234520",
                webhookId: UNRELATED_WEBHOOK_ID,
                authorId: UNRELATED_WEBHOOK_ID,
                username: "Mingyue",
                content: 'tl! ja "Hello"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 8: Unrelated webhook");
            passedCases++;
            console.log("✓ Case 8 passed: Unrelated webhook rejected.");
        }
        // Case 9: Unrelated bot with webhookId = null → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234521",
                webhookId: null,
                authorId: UNRELATED_BOT_ID,
                authorBot: true,
                username: "RandomBot",
                content: "s! hello",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234522",
                webhookId: null,
                authorId: UNRELATED_BOT_ID,
                authorBot: true,
                username: "RandomBot",
                content: '<Mingyue> tl! ja "Hello"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 9: Unrelated bot");
            passedCases++;
            console.log("✓ Case 9 passed: Unrelated bot (webhookId = null) rejected.");
        }
        // Case 10: Empty webhook username → rejected
        {
            resetCounters();
            const sentBefore = harness.sentMessages.length;
            for (const [idx, emptyName] of ["", "   "].entries()) {
                yield dispatchMessageCreate(harness.buildRealMessage({
                    id: `131234567890123452${3 + idx * 3}`,
                    username: emptyName,
                    content: "s! hello",
                }));
                yield dispatchMessageCreate(harness.buildRealMessage({
                    id: `131234567890123452${4 + idx * 3}`,
                    username: emptyName,
                    content: "<Steve> s! hello",
                }));
                yield dispatchMessageCreate(harness.buildRealMessage({
                    id: `131234567890123452${5 + idx * 3}`,
                    username: emptyName,
                    content: 'tl! ja "Hello"',
                }));
            }
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 10: Empty webhook username");
            passedCases++;
            console.log("✓ Case 10 passed: Empty webhook username rejected.");
        }
        // Case 11: Normal Discord human `s!` → existing behavior preserved
        {
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            const sentBefore = harness.sentMessages.length;
            const msg = harness.buildRealMessage({
                id: "1312345678901234530",
                webhookId: null,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "DiscordHuman",
                content: "s! Tell me a story about starlight.",
            });
            yield dispatchMessageCreate(msg);
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore + 1);
            assert_1.default.strictEqual(convoCalls[convoCalls.length - 1].userId, HUMAN_USER_ID);
            assert_1.default.strictEqual(retrieveCalls.length, 1, "Human must retain memory retrieval");
            assert_1.default.strictEqual(embeddingUtilCalls.length, 1, "Human must retain embeddings");
            assert_1.default.strictEqual(searchVectorCalls.length, 2, "Human must retain Qdrant search");
            assert_1.default.strictEqual(queuePushCalls.length, 1, "Human must retain CognitionQueue");
            assert_1.default.strictEqual(queuePushCalls[0].userId, HUMAN_USER_ID);
            passedCases++;
            console.log("✓ Case 11 passed: Normal Discord human s! behavior fully preserved.");
        }
        // Case 12: Seraphina's own messages → rejected
        {
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            const sentBefore = harness.sentMessages.length;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234531",
                webhookId: null,
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                username: "Seraphina",
                content: "s! echo loop test",
            }));
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234532",
                webhookId: null,
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                username: "Seraphina",
                content: 'tl! ja "echo loop"',
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assertZeroLongTermCognition("Case 12: Seraphina self-message");
            passedCases++;
            console.log("✓ Case 12 passed: Seraphina self-messages rejected.");
        }
        // Case 13: Different Minecraft players maintain separate ChatMemory identities
        {
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234533",
                username: "Mingyue",
                content: "s! Remember I love building lantern towers.",
            }));
            assertZeroLongTermCognition("Case 13: Mingyue non-trivial s!");
            resetCounters();
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234534",
                username: "Alex",
                content: "s! Remember I love redstone contraptions.",
            }));
            assertZeroLongTermCognition("Case 13: Alex non-trivial s!");
            resetCounters();
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234535",
                username: "Mingyue",
                content: "s! What do I love building?",
            }));
            const mingyueSnap = historySnapshots[historySnapshots.length - 1];
            assert_1.default.strictEqual(mingyueSnap.userId, `mc:${GUILD_ID}:name:mingyue`);
            const mingyueHist = mingyueSnap.history
                .map((h) => { var _a, _b, _c; return (_c = (_b = (_a = h.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text) !== null && _c !== void 0 ? _c : ""; })
                .join(" | ");
            assert_1.default.ok(mingyueHist.includes("lantern towers"));
            assert_1.default.ok(!mingyueHist.includes("redstone contraptions"));
            assertZeroLongTermCognition("Case 13: Mingyue follow-up");
            resetCounters();
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234536",
                username: "Alex",
                content: "s! What do I love?",
            }));
            const alexSnap = historySnapshots[historySnapshots.length - 1];
            assert_1.default.strictEqual(alexSnap.userId, `mc:${GUILD_ID}:name:alex`);
            const alexHist = alexSnap.history
                .map((h) => { var _a, _b, _c; return (_c = (_b = (_a = h.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text) !== null && _c !== void 0 ? _c : ""; })
                .join(" | ");
            assert_1.default.ok(alexHist.includes("redstone contraptions"));
            assert_1.default.ok(!alexHist.includes("lantern towers"));
            assert_1.default.ok(!chatStore.has(WEBHOOK_ID));
            assertZeroLongTermCognition("Case 13: Alex follow-up");
            passedCases++;
            console.log("✓ Case 13 passed: Different Minecraft webhook players maintain isolated ChatMemory.");
        }
        // Case 14: Invalid and empty Minecraft commands → rejected
        {
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            const sentBefore = harness.sentMessages.length;
            const genBefore = generateContentCalls;
            const convoBefore = convoCalls.length;
            for (const [idx, badCmd] of [
                "s!",
                "s!   ",
                "hello everyone",
                "t! garyou tensei",
            ].entries()) {
                yield dispatchMessageCreate(harness.buildRealMessage({
                    id: `131234567890123454${idx}`,
                    username: "Mingyue",
                    content: badCmd,
                }));
            }
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assert_1.default.strictEqual(convoCalls.length, convoBefore);
            // Invalid tl! returns usage message without calling Gemini or touching memory
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234549",
                username: "Mingyue",
                content: "tl! zz Hello",
            }));
            assert_1.default.strictEqual(generateContentCalls, genBefore, "Invalid tl! must not call Gemini");
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore + 1);
            assert_1.default.strictEqual(harness.sentMessages[harness.sentMessages.length - 1].payload.content, minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            assertZeroLongTermCognition("Case 14: Invalid/empty Minecraft commands");
            passedCases++;
            console.log("✓ Case 14 passed: Invalid and empty Minecraft commands rejected cleanly.");
        }
        // Case 15: Existing achievement handling remains unaffected
        {
            (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
            resetCounters();
            cognitionQueue_1.CognitionQueue.length = 0;
            const sentBefore = harness.sentMessages.length;
            const genBefore = generateContentCalls;
            // Webhook cannot trigger achievement commentary
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234550",
                webhookId: WEBHOOK_ID,
                username: "Mingyue",
                content: "Steve has made the advancement [Stone Age]",
            }));
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore);
            assert_1.default.strictEqual(generateContentCalls, genBefore);
            // Configured bridge bot (webhookId = null) triggers achievement commentary
            yield dispatchMessageCreate(harness.buildRealMessage({
                id: "1312345678901234551",
                webhookId: null,
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Steve has made the advancement [Stone Age]",
            }));
            assert_1.default.strictEqual(generateContentCalls, genBefore + 1);
            assert_1.default.strictEqual(harness.sentMessages.length, sentBefore + 1);
            assert_1.default.strictEqual(harness.sentMessages[harness.sentMessages.length - 1].payload.content, "Nice advancement, Steve!");
            assertZeroLongTermCognition("Case 15: Achievement commentary");
            passedCases++;
            console.log("✓ Case 15 passed: Existing achievement handling remains unaffected.");
        }
        assert_1.default.strictEqual(passedCases, 15, "All 15 required webhook integration cases must pass");
    }
    finally {
        harness.destroy();
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, minecraftBridgeUtils_1.resetAchievementRuntimeState)();
        (0, configCache_1.invalidateGuildConfigCache)(GUILD_ID);
        (0, configCache_1.invalidateGuildConfigCache)(WRONG_GUILD_ID);
        chatMemorySchema_1.default.findOne = origFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
        configSchema_1.default.findOne = origConfigFindOne;
        userSchema_1.default.findOne = origUserFindOne;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        seraphinaPrompt_1.genAI.models.generateContent = origGenerateContent;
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
        episodicMemorySchema_1.default.create = origEpiCreate;
        semanticMemorySchema_1.default.find = origSemFind;
        semanticMemorySchema_1.default.create = origSemCreate;
        relationshipStateSchema_1.default.findOne = origRelFindOne;
        relationshipStateSchema_1.default.create = origRelCreate;
        reflectiveMemorySchema_1.default.find = origRefFind;
        reflectiveMemorySchema_1.default.create = origRefCreate;
    }
    console.log(`\nAll ${passedCases}/15 Realistic discord.js Minecraft Webhook Recognition Tests Passed Successfully!`);
});
runTests().catch((err) => {
    console.error("Realistic Minecraft Webhook Recognition tests failed:", err);
    process.exit(1);
});
