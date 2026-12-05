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
const assert_1 = __importDefault(require("assert"));
const discord_js_1 = require("discord.js");
const cognitionQueue_1 = require("../cognition/queues.ts/cognitionQueue");
const openai_1 = require("../cognition/utils/openai");
const qdrant_1 = require("../cognition/vector/qdrant");
const handleMinecraftAchievements_1 = __importDefault(require("../events/messageCreate/handleMinecraftAchievements"));
const handleMinecraftTranslation_1 = __importDefault(require("../events/messageCreate/handleMinecraftTranslation"));
const handleSeraphinaTalk_1 = __importDefault(require("../events/messageCreate/handleSeraphinaTalk"));
const handleToramQuery_1 = __importDefault(require("../events/messageCreate/handleToramQuery"));
const eventHandler_1 = __importDefault(require("../handlers/eventHandler"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const configSchema_1 = __importDefault(require("../models/configSchema"));
const userSchema_1 = __importDefault(require("../models/userSchema"));
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const configCache_1 = require("../utils/configCache");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const translateMinecraftMessage_1 = require("../utils/LLMUtils/translateMinecraftMessage");
const minecraftBridgeUtils_1 = require("../utils/minecraftBridgeUtils");
const retrieveMemoriesModule = require("../cognition/vector/retrieveMemories");
const generateEmbeddingModule = require("../cognition/vector/generateEmbedding");
const qdrantModule = require("../cognition/vector/qdrant");
const memoryExtractorsModule = require("../cognition/vector/memoryExtractors");
const GUILD_ID = "940123225831120947";
const WRONG_GUILD_ID = "940888888888888888";
const MC_CHANNEL_ID = "111111111111111111";
const OTHER_CHANNEL_ID = "222222222222222222";
const WEBHOOK_ID = "333333333333333333";
const OTHER_WEBHOOK_ID = "444444444444444444";
const BRIDGE_BOT_ID = "555555555555555555";
const OTHER_BOT_ID = "666666666666666666";
const SERAPHINA_BOT_ID = "777777777777777777";
const HUMAN_USER_ID = "888888888888888888";
const DEFAULT_LEVEL_CONFIG = {
    ignoredChannels: [],
    notificationChannelID: "",
    xpCooldown: 5000,
    levelRoles: [],
    xpFromAttachments: true,
    xpFromEmbeds: true,
    xpFromEmojis: true,
    xpFromStickers: true,
    xpFromText: true,
};
const makeMcConfig = (overrides = {}) => (Object.assign({ enabled: true, channelID: MC_CHANNEL_ID, webhookID: WEBHOOK_ID, bridgeBotID: BRIDGE_BOT_ID, achievementCommentaryEnabled: true, achievementCommentaryProbability: 1, globalCooldownSeconds: 120, perPlayerCooldownSeconds: 600 }, overrides));
const setGuildMcConfig = (overrides = {}) => {
    (0, configCache_1.setCachedGuildConfig)(GUILD_ID, {
        serverID: GUILD_ID,
        moodConfig: { seraphinaMood: "serene" },
        minecraftConfig: makeMcConfig(overrides),
    });
};
const makeFakeClient = () => ({
    user: { id: SERAPHINA_BOT_ID, username: "Seraphina" },
});
const makeFakeMessage = (overrides = {}) => {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    return ({
        id: (_a = overrides.id) !== null && _a !== void 0 ? _a : "tl_msg_1",
        content: (_b = overrides.content) !== null && _b !== void 0 ? _b : "",
        guild: { id: GUILD_ID },
        author: {
            id: (_c = overrides.authorId) !== null && _c !== void 0 ? _c : HUMAN_USER_ID,
            bot: (_d = overrides.authorBot) !== null && _d !== void 0 ? _d : false,
            username: (_e = overrides.username) !== null && _e !== void 0 ? _e : "DiscordPlayer",
            displayName: (_f = overrides.username) !== null && _f !== void 0 ? _f : "DiscordPlayer",
        },
        member: overrides.webhookId
            ? null
            : { displayName: (_g = overrides.username) !== null && _g !== void 0 ? _g : "DiscordPlayer" },
        webhookId: (_h = overrides.webhookId) !== null && _h !== void 0 ? _h : null,
        attachments: new Map(),
        embeds: [],
        channel: {
            id: (_j = overrides.channelId) !== null && _j !== void 0 ? _j : MC_CHANNEL_ID,
            type: discord_js_1.ChannelType.GuildText,
            messages: {
                fetch: () => __awaiter(void 0, void 0, void 0, function* () { return new Map(); }),
            },
            send: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                if (overrides.onSend) {
                    yield overrides.onSend(payload);
                }
            }),
        },
    });
};
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    console.log("Starting Minecraft Translation (tl!) Offline Tests...\n");
    const origGenerateContent = seraphinaPrompt_1.genAI.models.generateContent;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origChatFindOne = chatMemorySchema_1.default.findOne;
    const origChatFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origChatCreate = chatMemorySchema_1.default.create;
    const origChatUpdateOne = chatMemorySchema_1.default.updateOne;
    const origConfigFindOne = configSchema_1.default.findOne;
    const origConfigUpdateOne = configSchema_1.default.updateOne;
    const origConfigFindOneAndUpdate = configSchema_1.default.findOneAndUpdate;
    const origConfigCreate = configSchema_1.default.create;
    const origUserFindOne = userSchema_1.default.findOne;
    const origQueuePush = cognitionQueue_1.CognitionQueue.push;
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
        // 1. Command Parsing Tests
        // ============================================================
        {
            // Valid quoted & unquoted formats
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)('tl! id "Hello everyone!"'), {
                valid: true,
                targetLanguageCode: "id",
                sourceText: "Hello everyone!",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)("tl! hi How are you?"), {
                valid: true,
                targetLanguageCode: "hi",
                sourceText: "How are you?",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)('tl! ja "Good morning!"'), {
                valid: true,
                targetLanguageCode: "ja",
                sourceText: "Good morning!",
            });
            // Mixed-case prefix and language code
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)('TL! ID "Hello everyone!"'), {
                valid: true,
                targetLanguageCode: "id",
                sourceText: "Hello everyone!",
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)("Tl! Ja Good morning!"), {
                valid: true,
                targetLanguageCode: "ja",
                sourceText: "Good morning!",
            });
            // Text containing punctuation and quotation marks
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)('tl! id He said "hello, world!" — right?'), {
                valid: true,
                targetLanguageCode: "id",
                sourceText: 'He said "hello, world!" — right?',
            });
            assert_1.default.deepStrictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)('tl! id "He said \\"hello!\\" — isn\'t it great?"'), {
                valid: true,
                targetLanguageCode: "id",
                sourceText: 'He said "hello!" — isn\'t it great?',
            });
            // Non-tl! messages return null
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)("Hello everyone!"), null);
            assert_1.default.strictEqual((0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)("s! hello"), null);
            // Missing language code
            for (const input of ["tl!", "tl!   ", 'tl! "Hello everyone!"']) {
                const res = (0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)(input);
                assert_1.default.strictEqual(res === null || res === void 0 ? void 0 : res.valid, false, `Expected invalid for: ${input}`);
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.usageMessage : "", minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            }
            // Invalid language code (never interpret missing/invalid code as source text)
            for (const input of [
                "tl! zz Hello",
                "tl! eng Hello",
                "tl! 12 Hello",
                "tl! en-US Hello",
                "tl! Hello everyone!",
                "tl!id Hello",
            ]) {
                const res = (0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)(input);
                assert_1.default.strictEqual(res === null || res === void 0 ? void 0 : res.valid, false, `Expected invalid for: ${input}`);
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.reason : "", "invalid_language_code");
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.usageMessage : "", minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            }
            // Missing text
            for (const input of ["tl! id", "tl! id   "]) {
                const res = (0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)(input);
                assert_1.default.strictEqual(res === null || res === void 0 ? void 0 : res.valid, false);
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.reason : "", "missing_text");
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.usageMessage : "", minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            }
            // Empty quoted text
            for (const input of ['tl! id ""', 'tl! id "   "']) {
                const res = (0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)(input);
                assert_1.default.strictEqual(res === null || res === void 0 ? void 0 : res.valid, false);
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.reason : "", "empty_quoted_text");
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.usageMessage : "", minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            }
            // Malformed quotation marks
            for (const input of [
                'tl! id "Hello everyone!',
                'tl! id "Hello" extra',
                'tl! id Hello everyone!"',
            ]) {
                const res = (0, minecraftBridgeUtils_1.parseMinecraftTranslationCommand)(input);
                assert_1.default.strictEqual(res === null || res === void 0 ? void 0 : res.valid, false, `Expected malformed quotes for: ${input}`);
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.reason : "", "malformed_quotes");
                assert_1.default.strictEqual(!(res === null || res === void 0 ? void 0 : res.valid) ? res === null || res === void 0 ? void 0 : res.usageMessage : "", minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            }
            console.log("✓ Test 1 passed: tl! command parsing and validation verified.");
        }
        // ============================================================
        // 2. Translation Generation, Prompting, Sanitization & Error Handling
        // ============================================================
        {
            const capturedRequests = [];
            seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                capturedRequests.push(req);
                return { text: "Halo semuanya! Temui Steve di x=100 https://example.com" };
            });
            const translated = yield (0, translateMinecraftMessage_1.translateMinecraftMessage)("id", "Hello everyone! Meet Steve at x=100 https://example.com");
            assert_1.default.strictEqual(capturedRequests.length, 1, "Must make exactly 1 Gemini call");
            assert_1.default.strictEqual(capturedRequests[0].model, seraphinaPrompt_1.aiModel);
            const sentPrompt = String((_e = (_d = (_c = (_b = (_a = capturedRequests[0].contents) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.parts) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.text) !== null && _e !== void 0 ? _e : "");
            assert_1.default.ok(sentPrompt.includes("ISO 639-1: id"), "Prompt must pass the target language code");
            assert_1.default.ok(sentPrompt.includes("Hello everyone! Meet Steve at x=100 https://example.com"), "Prompt must preserve source text");
            assert_1.default.strictEqual(translated, "Halo semuanya! Temui Steve di x=100 https://example.com");
            // Model error handled safely without leaking API error text and without retrying
            capturedRequests.length = 0;
            seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                capturedRequests.push(req);
                throw new Error("Simulated secret API quota error");
            });
            const failedResult = yield (0, translateMinecraftMessage_1.translateMinecraftMessage)("hi", "How are you?");
            assert_1.default.strictEqual(capturedRequests.length, 1, "Must not retry on failure");
            assert_1.default.strictEqual(failedResult, translateMinecraftMessage_1.TRANSLATION_FAILURE_MESSAGE);
            assert_1.default.ok(!failedResult.includes("secret API quota error"));
            // Overly long input rejected before calling Gemini
            capturedRequests.length = 0;
            const tooLongResult = yield (0, translateMinecraftMessage_1.translateMinecraftMessage)("ja", "a".repeat(translateMinecraftMessage_1.MAX_TRANSLATION_INPUT_CHARS + 50));
            assert_1.default.strictEqual(capturedRequests.length, 0);
            assert_1.default.strictEqual(tooLongResult, translateMinecraftMessage_1.TRANSLATION_TOO_LONG_MESSAGE);
            // Output sanitization: no mentions, no command prefixes, length bounded
            assert_1.default.strictEqual((0, translateMinecraftMessage_1.sanitizeTranslationOutput)("tl! s! <@123456789012345678> <@&987654321> @everyone @here Halo!"), "everyone here Halo!");
            assert_1.default.strictEqual((0, translateMinecraftMessage_1.sanitizeTranslationOutput)("t!   Bonjour!"), "Bonjour!");
            const hugeOutput = "x".repeat(translateMinecraftMessage_1.MAX_TRANSLATION_OUTPUT_CHARS + 500);
            const bounded = (0, translateMinecraftMessage_1.sanitizeTranslationOutput)(hugeOutput);
            assert_1.default.ok(bounded && bounded.length <= translateMinecraftMessage_1.MAX_TRANSLATION_OUTPUT_CHARS);
            assert_1.default.ok(bounded.length < 2000, "Output must remain below Discord's 2000-char limit");
            console.log("✓ Test 2 passed: Translation generation, sanitization, limits, and error handling verified.");
        }
        // ============================================================
        // 3. Handler-Level Minecraft-Only Routing & Strict Zero-Memory Isolation
        // ============================================================
        {
            const client = makeFakeClient();
            setGuildMcConfig({ enabled: true });
            const sentPayloads = [];
            let geminiGenCalls = 0;
            let chatReads = 0;
            let chatWrites = 0;
            let queuePushes = 0;
            let retrievalCalls = 0;
            let embeddingUtilCalls = 0;
            let embedApiCalls = 0;
            let searchVectorCalls = 0;
            let qdrantCalls = 0;
            let extractorCalls = 0;
            let openAiCalls = 0;
            let mongoWrites = 0;
            let longTermModelReads = 0;
            seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c, _d, _e;
                geminiGenCalls++;
                const promptText = String((_e = (_d = (_c = (_b = (_a = req === null || req === void 0 ? void 0 : req.contents) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.parts) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.text) !== null && _e !== void 0 ? _e : "");
                if (promptText.includes("ISO 639-1: id")) {
                    return { text: "tl! @everyone Halo semuanya!" };
                }
                if (promptText.includes("ISO 639-1: hi")) {
                    return { text: "आप कैसे हैं?" };
                }
                return { text: "おはようございます！" };
            });
            seraphinaPrompt_1.genAI.chats.create = () => {
                throw new Error("handleSeraphinaTalk should not be invoked for tl! messages");
            };
            // Memory / DB / Cognition spies
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                chatReads++;
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                chatWrites++;
                return null;
            });
            chatMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
                chatWrites++;
                return null;
            });
            chatMemorySchema_1.default.updateOne = () => __awaiter(void 0, void 0, void 0, function* () {
                chatWrites++;
                return null;
            });
            configSchema_1.default.findOne = () => {
                mongoWrites++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) };
            };
            configSchema_1.default.updateOne = () => __awaiter(void 0, void 0, void 0, function* () {
                mongoWrites++;
                return null;
            });
            configSchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                mongoWrites++;
                return null;
            });
            configSchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
                mongoWrites++;
                return null;
            });
            cognitionQueue_1.CognitionQueue.push = (...items) => {
                queuePushes += items.length;
                return origQueuePush.apply(cognitionQueue_1.CognitionQueue, items);
            };
            retrieveMemoriesModule.retriveRelatedMemories = () => __awaiter(void 0, void 0, void 0, function* () {
                retrievalCalls++;
                return "";
            });
            generateEmbeddingModule.generateEmbedding = () => __awaiter(void 0, void 0, void 0, function* () {
                embeddingUtilCalls++;
                return [];
            });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                embedApiCalls++;
                return { embeddings: undefined };
            });
            qdrantModule.searchVector = () => __awaiter(void 0, void 0, void 0, function* () {
                searchVectorCalls++;
                return [];
            });
            qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () {
                qdrantCalls++;
                return [];
            });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () {
                qdrantCalls++;
                return {};
            });
            qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                qdrantCalls++;
                return {};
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
            episodicMemorySchema_1.default.find = () => {
                longTermModelReads++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            semanticMemorySchema_1.default.find = () => {
                longTermModelReads++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            relationshipStateSchema_1.default.findOne = () => {
                longTermModelReads++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) };
            };
            reflectiveMemorySchema_1.default.find = () => {
                longTermModelReads++;
                return { sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }) };
            };
            const dispatchAllHandlers = (overrides) => __awaiter(void 0, void 0, void 0, function* () {
                var _a;
                const channelId = (_a = overrides === null || overrides === void 0 ? void 0 : overrides.channelId) !== null && _a !== void 0 ? _a : MC_CHANNEL_ID;
                const msg = makeFakeMessage(Object.assign(Object.assign({}, overrides), { channelId, onSend: (payload) => sentPayloads.push({ channelId, payload }) }));
                yield Promise.all([
                    (0, handleMinecraftTranslation_1.default)(client, msg),
                    (0, handleSeraphinaTalk_1.default)(client, msg),
                    (0, handleMinecraftAchievements_1.default)(client, msg),
                    (0, handleToramQuery_1.default)(client, msg),
                ]);
            });
            // Accepted: Configured shared webhook (<Steve>, **Alex:**, MinerBob »)
            yield dispatchAllHandlers({
                id: "tl_wh_shared_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: '<Steve> tl! id "Hello everyone!"',
            });
            assert_1.default.strictEqual(geminiGenCalls, 1);
            assert_1.default.strictEqual(sentPayloads.length, 1);
            assert_1.default.strictEqual(sentPayloads[0].channelId, MC_CHANNEL_ID);
            assert_1.default.strictEqual(sentPayloads[0].payload.content, "everyone Halo semuanya!", "Command prefix and @everyone must be stripped from sent translation");
            assert_1.default.deepStrictEqual(sentPayloads[0].payload.allowedMentions, {
                parse: [],
            });
            // Accepted: Configured per-player webhook
            yield dispatchAllHandlers({
                id: "tl_wh_perplayer_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Alex",
                content: "tl! hi How are you?",
            });
            assert_1.default.strictEqual(geminiGenCalls, 2);
            assert_1.default.strictEqual(sentPayloads.length, 2);
            assert_1.default.strictEqual(sentPayloads[1].payload.content, "आप कैसे हैं?");
            // Accepted: Configured bridge bot with valid relayed player chat
            yield dispatchAllHandlers({
                id: "tl_bot_relayed_1",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                webhookId: null,
                username: "MCBridgeBot",
                content: 'MinerBob » tl! ja "Good morning!"',
            });
            assert_1.default.strictEqual(geminiGenCalls, 3);
            assert_1.default.strictEqual(sentPayloads.length, 3);
            assert_1.default.strictEqual(sentPayloads[2].payload.content, "おはようございます！");
            // Invalid tl! syntax from authorized Minecraft player returns usage without calling Gemini
            yield dispatchAllHandlers({
                id: "tl_invalid_usage_1",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: 'tl! "Missing code"',
            });
            assert_1.default.strictEqual(geminiGenCalls, 3, "Invalid syntax must not call Gemini");
            assert_1.default.strictEqual(sentPayloads.length, 4);
            assert_1.default.strictEqual(sentPayloads[3].payload.content, minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
            // Rejected sources: normal human (MC channel & other channel), unconfigured bot, unconfigured webhook,
            // wrong channel, ordinary announcements, system messages, Seraphina self-message, disabled integration
            const sentBeforeRejects = sentPayloads.length;
            const genBeforeRejects = geminiGenCalls;
            // Normal Discord human in configured MC channel
            yield dispatchAllHandlers({
                id: "tl_rej_human_mc",
                channelId: MC_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "DiscordHuman",
                content: 'tl! id "Hello everyone!"',
            });
            // Normal Discord human outside MC channel
            yield dispatchAllHandlers({
                id: "tl_rej_human_other",
                channelId: OTHER_CHANNEL_ID,
                authorId: HUMAN_USER_ID,
                authorBot: false,
                username: "DiscordHuman",
                content: 'tl! id "Hello everyone!"',
            });
            // Unconfigured bot
            yield dispatchAllHandlers({
                id: "tl_rej_other_bot",
                authorId: OTHER_BOT_ID,
                authorBot: true,
                username: "RandomBot",
                content: '<Steve> tl! id "Hello"',
            });
            // Unconfigured webhook
            yield dispatchAllHandlers({
                id: "tl_rej_other_wh",
                authorId: OTHER_WEBHOOK_ID,
                authorBot: true,
                webhookId: OTHER_WEBHOOK_ID,
                username: "Steve",
                content: 'tl! id "Hello"',
            });
            // Wrong channel (configured webhook & configured bridge bot)
            yield dispatchAllHandlers({
                id: "tl_rej_wrong_chan_wh",
                channelId: OTHER_CHANNEL_ID,
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: 'tl! id "Hello"',
            });
            yield dispatchAllHandlers({
                id: "tl_rej_wrong_chan_bot",
                channelId: OTHER_CHANNEL_ID,
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: '<Steve> tl! id "Hello"',
            });
            // Ordinary bridge announcements & system messages
            yield dispatchAllHandlers({
                id: "tl_rej_notice",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Notice: tl! id is enabled",
            });
            yield dispatchAllHandlers({
                id: "tl_rej_join",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: "Steve joined the game",
            });
            yield dispatchAllHandlers({
                id: "tl_rej_shared_wh_system",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Minecraft",
                content: 'tl! id "System message without player"',
            });
            // Seraphina's own message
            yield dispatchAllHandlers({
                id: "tl_rej_self",
                authorId: SERAPHINA_BOT_ID,
                authorBot: true,
                username: "Seraphina",
                content: '<Steve> tl! id "Loop test"',
            });
            // Disabled integration
            setGuildMcConfig({ enabled: false });
            yield dispatchAllHandlers({
                id: "tl_rej_disabled_wh",
                authorId: WEBHOOK_ID,
                authorBot: true,
                webhookId: WEBHOOK_ID,
                username: "Steve",
                content: 'tl! id "Hello"',
            });
            yield dispatchAllHandlers({
                id: "tl_rej_disabled_bot",
                authorId: BRIDGE_BOT_ID,
                authorBot: true,
                username: "MCBridgeBot",
                content: '<Steve> tl! id "Hello"',
            });
            assert_1.default.strictEqual(sentPayloads.length, sentBeforeRejects, "All unauthorized, human, wrong-channel, announcement, self, and disabled tl! messages must be rejected");
            assert_1.default.strictEqual(geminiGenCalls, genBeforeRejects);
            // Strict stateless / zero-memory assertions
            assert_1.default.strictEqual(chatReads, 0, "tl! must perform 0 ChatMemory reads");
            assert_1.default.strictEqual(chatWrites, 0, "tl! must perform 0 ChatMemory writes");
            assert_1.default.strictEqual(queuePushes, 0, "tl! must perform 0 CognitionQueue pushes");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0);
            assert_1.default.strictEqual(retrievalCalls, 0, "tl! must perform 0 memory retrieval calls");
            assert_1.default.strictEqual(embeddingUtilCalls, 0, "tl! must perform 0 embedding utility calls");
            assert_1.default.strictEqual(embedApiCalls, 0, "tl! must perform 0 embedding API calls");
            assert_1.default.strictEqual(searchVectorCalls, 0, "tl! must perform 0 Qdrant searchVector calls");
            assert_1.default.strictEqual(qdrantCalls, 0, "tl! must perform 0 Qdrant calls");
            assert_1.default.strictEqual(extractorCalls, 0, "tl! must perform 0 long-term extractor calls");
            assert_1.default.strictEqual(openAiCalls, 0, "tl! must perform 0 OpenAI calls");
            assert_1.default.strictEqual(mongoWrites, 0, "tl! must perform 0 MongoDB persistence/fallback calls");
            assert_1.default.strictEqual(longTermModelReads, 0, "tl! must perform 0 long-term memory model reads");
            console.log("✓ Test 3 passed: Minecraft-only routing, non-interference, and strict zero-memory isolation verified.");
        }
        // ============================================================
        // 4. Realistic discord.js Webhook & Production eventHandler Dispatch Tests
        // ============================================================
        {
            const realClient = new discord_js_1.Client({
                intents: [
                    discord_js_1.IntentsBitField.Flags.Guilds,
                    discord_js_1.IntentsBitField.Flags.GuildMessages,
                    discord_js_1.IntentsBitField.Flags.MessageContent,
                ],
            });
            const unhandledRejections = [];
            const onUnhandledRejection = (reason) => {
                unhandledRejections.push(reason);
            };
            process.on("unhandledRejection", onUnhandledRejection);
            try {
                const rawSelf = {
                    id: SERAPHINA_BOT_ID,
                    username: "Seraphina",
                    discriminator: "0",
                    bot: true,
                    avatar: null,
                };
                realClient.user = new discord_js_1.ClientUser(realClient, rawSelf);
                realClient.users._add(rawSelf, true);
                const sentPayloads = [];
                const registerGuildAndChannels = (guildId, channelIds) => {
                    const guild = realClient.guilds._add({
                        id: guildId,
                        name: `TestGuild-${guildId}`,
                        owner_id: HUMAN_USER_ID,
                        roles: [],
                        emojis: [],
                        features: [],
                    });
                    for (const channelId of channelIds) {
                        const channel = realClient.channels._add({
                            id: channelId,
                            type: discord_js_1.ChannelType.GuildText,
                            guild_id: guildId,
                            name: `channel-${channelId}`,
                        }, guild);
                        channel.send = (payload) => __awaiter(void 0, void 0, void 0, function* () {
                            sentPayloads.push({ guildId, channelId, payload });
                            return payload;
                        });
                        channel.messages.fetch = () => __awaiter(void 0, void 0, void 0, function* () { return new discord_js_1.Collection(); });
                    }
                };
                registerGuildAndChannels(GUILD_ID, [MC_CHANNEL_ID, OTHER_CHANNEL_ID]);
                registerGuildAndChannels(WRONG_GUILD_ID, [MC_CHANNEL_ID, OTHER_CHANNEL_ID]);
                const buildRealWebhookOrHumanMessage = (options) => {
                    var _a, _b, _c, _d, _e;
                    const guildId = (_a = options.guildId) !== null && _a !== void 0 ? _a : GUILD_ID;
                    const channelId = (_b = options.channelId) !== null && _b !== void 0 ? _b : MC_CHANNEL_ID;
                    const webhookId = options.webhookId !== undefined ? options.webhookId : WEBHOOK_ID;
                    const username = options.username !== undefined ? options.username : "Mingyue";
                    const authorId = (_d = (_c = options.authorId) !== null && _c !== void 0 ? _c : webhookId) !== null && _d !== void 0 ? _d : HUMAN_USER_ID;
                    const authorBot = options.authorBot !== undefined ? options.authorBot : Boolean(webhookId);
                    const rawPayload = {
                        id: options.id,
                        type: 0,
                        content: options.content,
                        channel_id: channelId,
                        guild_id: guildId,
                        author: {
                            id: authorId,
                            username,
                            avatar: null,
                            discriminator: webhookId ? "0000" : "0",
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
                        rawPayload.webhook_id = webhookId;
                    }
                    const msg = new discord_js_1.Message(realClient, rawPayload);
                    const targetGuild = realClient.guilds.cache.get(guildId);
                    if (targetGuild && ((_e = msg.guild) === null || _e === void 0 ? void 0 : _e.id) !== guildId) {
                        Object.defineProperty(msg, "guild", { value: targetGuild });
                    }
                    return msg;
                };
                // Wrap client.on so we can deterministically await the real async eventHandler listener
                const pendingEventPromises = [];
                const origOn = realClient.on.bind(realClient);
                realClient.on = (event, listener) => {
                    return origOn(event, (...args) => {
                        const res = listener(...args);
                        if (res && typeof res.then === "function") {
                            pendingEventPromises.push(res);
                        }
                        return res;
                    });
                };
                // Register actual production eventHandler
                (0, eventHandler_1.default)(realClient);
                assert_1.default.strictEqual(realClient.listenerCount("messageCreate"), 1, "Production eventHandler must register messageCreate listener");
                const dispatchViaEventHandler = (msg) => __awaiter(void 0, void 0, void 0, function* () {
                    assert_1.default.strictEqual(msg instanceof discord_js_1.Message, true);
                    assert_1.default.strictEqual(msg.author instanceof discord_js_1.User, true);
                    realClient.emit("messageCreate", msg);
                    const pending = pendingEventPromises.splice(0);
                    assert_1.default.strictEqual(pending.length, 1, "messageCreate dispatch must invoke registered listener");
                    yield Promise.all(pending);
                });
                const guildConfigs = new Map([
                    [
                        GUILD_ID,
                        {
                            serverID: GUILD_ID,
                            levelConfig: DEFAULT_LEVEL_CONFIG,
                            moodConfig: { seraphinaMood: "serene" },
                            minecraftConfig: makeMcConfig({
                                enabled: true,
                                channelID: MC_CHANNEL_ID,
                                webhookID: WEBHOOK_ID,
                                bridgeBotID: BRIDGE_BOT_ID,
                            }),
                        },
                    ],
                    [
                        WRONG_GUILD_ID,
                        {
                            serverID: WRONG_GUILD_ID,
                            levelConfig: DEFAULT_LEVEL_CONFIG,
                            moodConfig: { seraphinaMood: "serene" },
                            minecraftConfig: makeMcConfig({
                                enabled: false,
                                channelID: "",
                                webhookID: "",
                                bridgeBotID: "",
                            }),
                        },
                    ],
                ]);
                (0, configCache_1.setCachedGuildConfig)(GUILD_ID, guildConfigs.get(GUILD_ID));
                (0, configCache_1.setCachedGuildConfig)(WRONG_GUILD_ID, guildConfigs.get(WRONG_GUILD_ID));
                configSchema_1.default.findOne = (filter) => ({
                    lean: () => __awaiter(void 0, void 0, void 0, function* () { var _a; return (_a = guildConfigs.get(filter === null || filter === void 0 ? void 0 : filter.serverID)) !== null && _a !== void 0 ? _a : null; }),
                });
                userSchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () { return null; });
                let chatReads = 0;
                let chatWrites = 0;
                let queuePushes = 0;
                let retrievalCalls = 0;
                let embeddingUtilCalls = 0;
                let embedApiCalls = 0;
                let searchVectorCalls = 0;
                let qdrantCalls = 0;
                let extractorCalls = 0;
                let openAiCalls = 0;
                let longTermModelReads = 0;
                let geminiCalls = 0;
                const capturedTranslationPrompts = [];
                const convoUserIds = [];
                const resetIsolationCounters = () => {
                    chatReads = 0;
                    chatWrites = 0;
                    queuePushes = 0;
                    retrievalCalls = 0;
                    embeddingUtilCalls = 0;
                    embedApiCalls = 0;
                    searchVectorCalls = 0;
                    qdrantCalls = 0;
                    extractorCalls = 0;
                    openAiCalls = 0;
                    longTermModelReads = 0;
                    cognitionQueue_1.CognitionQueue.length = 0;
                };
                const assertZeroMemoryIsolation = (label) => {
                    assert_1.default.strictEqual(chatReads, 0, `${label}: 0 ChatMemory reads`);
                    assert_1.default.strictEqual(chatWrites, 0, `${label}: 0 ChatMemory writes`);
                    assert_1.default.strictEqual(queuePushes, 0, `${label}: 0 CognitionQueue pushes`);
                    assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, `${label}: empty CognitionQueue`);
                    assert_1.default.strictEqual(retrievalCalls, 0, `${label}: 0 long-term retrieval calls`);
                    assert_1.default.strictEqual(embeddingUtilCalls, 0, `${label}: 0 embedding utility calls`);
                    assert_1.default.strictEqual(embedApiCalls, 0, `${label}: 0 embedding API calls`);
                    assert_1.default.strictEqual(searchVectorCalls, 0, `${label}: 0 Qdrant searchVector calls`);
                    assert_1.default.strictEqual(qdrantCalls, 0, `${label}: 0 Qdrant calls`);
                    assert_1.default.strictEqual(extractorCalls, 0, `${label}: 0 memory extractor calls`);
                    assert_1.default.strictEqual(openAiCalls, 0, `${label}: 0 OpenAI calls`);
                    assert_1.default.strictEqual(longTermModelReads, 0, `${label}: 0 long-term model reads`);
                };
                chatMemorySchema_1.default.findOne = (filter) => __awaiter(void 0, void 0, void 0, function* () {
                    chatReads++;
                    convoUserIds.push(filter.userID);
                    return null;
                });
                chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                    chatWrites++;
                    return { userID: "mock", messages: [] };
                });
                chatMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
                    chatWrites++;
                    return null;
                });
                chatMemorySchema_1.default.updateOne = () => __awaiter(void 0, void 0, void 0, function* () {
                    chatWrites++;
                    return null;
                });
                cognitionQueue_1.CognitionQueue.push = (...items) => {
                    queuePushes += items.length;
                    return origQueuePush.apply(cognitionQueue_1.CognitionQueue, items);
                };
                retrieveMemoriesModule.retriveRelatedMemories = () => __awaiter(void 0, void 0, void 0, function* () {
                    retrievalCalls++;
                    return "";
                });
                generateEmbeddingModule.generateEmbedding = () => __awaiter(void 0, void 0, void 0, function* () {
                    embeddingUtilCalls++;
                    return [];
                });
                seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                    embedApiCalls++;
                    return { embeddings: undefined };
                });
                qdrantModule.searchVector = () => __awaiter(void 0, void 0, void 0, function* () {
                    searchVectorCalls++;
                    return [];
                });
                qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () {
                    qdrantCalls++;
                    return [];
                });
                qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () {
                    qdrantCalls++;
                    return {};
                });
                qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                    qdrantCalls++;
                    return {};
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
                episodicMemorySchema_1.default.find = () => {
                    longTermModelReads++;
                    return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
                };
                semanticMemorySchema_1.default.find = () => {
                    longTermModelReads++;
                    return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
                };
                relationshipStateSchema_1.default.findOne = () => {
                    longTermModelReads++;
                    return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) };
                };
                reflectiveMemorySchema_1.default.find = () => {
                    longTermModelReads++;
                    return { sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }) };
                };
                let geminiMode = "normal";
                seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                    var _a, _b, _c, _d, _e;
                    geminiCalls++;
                    const promptText = String((_e = (_d = (_c = (_b = (_a = req === null || req === void 0 ? void 0 : req.contents) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.parts) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.text) !== null && _e !== void 0 ? _e : "");
                    capturedTranslationPrompts.push(promptText);
                    if (geminiMode === "throw") {
                        throw new Error("Simulated Gemini network error");
                    }
                    if (geminiMode === "empty") {
                        return { text: "" };
                    }
                    if (promptText.includes("ISO 639-1: id") && promptText.includes("welcome to our server")) {
                        return { text: "Halo semuanya, selamat datang di server kami!" };
                    }
                    if (promptText.includes("ISO 639-1: id")) {
                        return { text: "Halo semuanya!" };
                    }
                    if (promptText.includes("ISO 639-1: ja") && promptText.includes("Good morning!")) {
                        return { text: "おはようございます！" };
                    }
                    if (promptText.includes("ISO 639-1: ja")) {
                        return { text: "みなさん、こんにちは！" };
                    }
                    if (promptText.includes("ISO 639-1: hi")) {
                        return { text: "आप कैसे हैं?" };
                    }
                    if (promptText.includes("ISO 639-1: es")) {
                        return { text: "Por favor protege la aldea de los zombis." };
                    }
                    return { text: "Translated text" };
                });
                seraphinaPrompt_1.genAI.chats.create = () => ({
                    sendMessage: (payload) => __awaiter(void 0, void 0, void 0, function* () {
                        var _a;
                        const text = String((_a = payload === null || payload === void 0 ? void 0 : payload.message) !== null && _a !== void 0 ? _a : "");
                        return { text: `Seraphina reply: ${text.split("\n").pop()}` };
                    }),
                });
                // Cases 1, 2, 3, 4, 5, 10, 14 + production failing example & success criterion
                const validWebhookCases = [
                    {
                        id: "1312345678902000001",
                        content: 'tl! id "Hello everyone!"',
                        expectedCode: "ISO 639-1: id",
                        expectedReply: "Halo semuanya!",
                    },
                    {
                        id: "1312345678902000002",
                        content: 'tl! id "Hello everyone, welcome to our server!"',
                        expectedCode: "ISO 639-1: id",
                        expectedReply: "Halo semuanya, selamat datang di server kami!",
                    },
                    {
                        id: "1312345678902000003",
                        content: 'tl! ja "Good morning!"',
                        expectedCode: "ISO 639-1: ja",
                        expectedReply: "おはようございます！",
                    },
                    {
                        id: "1312345678902000004",
                        content: 'tl! ja "Hello everyone!"',
                        expectedCode: "ISO 639-1: ja",
                        expectedReply: "みなさん、こんにちは！",
                    },
                    {
                        id: "1312345678902000005",
                        content: 'tl! hi "How are you?"',
                        expectedCode: "ISO 639-1: hi",
                        expectedReply: "आप कैसे हैं?",
                    },
                    {
                        id: "1312345678902000006",
                        content: "tl! es Please protect the village from zombies.",
                        expectedCode: "ISO 639-1: es",
                        expectedReply: "Por favor protege la aldea de los zombis.",
                    },
                    {
                        id: "1312345678902000007",
                        content: 'TL! Id "Hello everyone!"',
                        expectedCode: "ISO 639-1: id",
                        expectedReply: "Halo semuanya!",
                    },
                ];
                for (const tc of validWebhookCases) {
                    resetIsolationCounters();
                    const sentBefore = sentPayloads.length;
                    const callsBefore = geminiCalls;
                    const msg = buildRealWebhookOrHumanMessage({
                        id: tc.id,
                        username: "Mingyue",
                        authorBot: true,
                        webhookId: WEBHOOK_ID,
                        content: tc.content,
                    });
                    assert_1.default.strictEqual(msg.author.bot, true);
                    assert_1.default.strictEqual(msg.webhookId, WEBHOOK_ID);
                    assert_1.default.strictEqual(msg.author.username, "Mingyue");
                    yield dispatchViaEventHandler(msg);
                    assert_1.default.strictEqual(geminiCalls, callsBefore + 1, `Expected 1 Gemini call for: ${tc.content}`);
                    assert_1.default.ok(capturedTranslationPrompts[capturedTranslationPrompts.length - 1].includes(tc.expectedCode), `Expected language code ${tc.expectedCode} in prompt for: ${tc.content}`);
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore + 1, `Expected 1 sent reply for: ${tc.content}`);
                    assert_1.default.strictEqual(sentPayloads[sentPayloads.length - 1].channelId, MC_CHANNEL_ID);
                    assert_1.default.strictEqual(sentPayloads[sentPayloads.length - 1].payload.content, tc.expectedReply);
                    assert_1.default.deepStrictEqual(sentPayloads[sentPayloads.length - 1].payload.allowedMentions, {
                        parse: [],
                    });
                    assertZeroMemoryIsolation(`Valid webhook translation (${tc.content})`);
                }
                // Cases 6, 7, 8, 9: Missing language code, invalid language code, empty quoted text, malformed quotes
                const invalidSyntaxCases = [
                    { id: "1312345678902000010", content: "tl!" },
                    { id: "1312345678902000011", content: 'tl! "Hello everyone!"' },
                    { id: "1312345678902000012", content: 'tl! zz "Hello everyone!"' },
                    { id: "1312345678902000013", content: 'tl! eng "Hello everyone!"' },
                    { id: "1312345678902000014", content: 'tl! id ""' },
                    { id: "1312345678902000015", content: 'tl! id "   "' },
                    { id: "1312345678902000016", content: 'tl! id "Hello everyone!' },
                    { id: "1312345678902000017", content: 'tl! id "Hello" trailing' },
                    { id: "1312345678902000018", content: 'tl! id Hello everyone!"' },
                ];
                for (const ic of invalidSyntaxCases) {
                    resetIsolationCounters();
                    const sentBefore = sentPayloads.length;
                    const callsBefore = geminiCalls;
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: ic.id,
                        username: "Mingyue",
                        authorBot: true,
                        webhookId: WEBHOOK_ID,
                        content: ic.content,
                    }));
                    assert_1.default.strictEqual(geminiCalls, callsBefore, `Invalid syntax must not call Gemini: ${ic.content}`);
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore + 1, `Usage reply expected for: ${ic.content}`);
                    assert_1.default.strictEqual(sentPayloads[sentPayloads.length - 1].payload.content, minecraftBridgeUtils_1.TRANSLATION_USAGE_MESSAGE);
                    assertZeroMemoryIsolation(`Invalid syntax (${ic.content})`);
                }
                // Cases 11, 12, 13: Wrong webhook ID, wrong channel, wrong guild rejected
                {
                    resetIsolationCounters();
                    const sentBefore = sentPayloads.length;
                    const callsBefore = geminiCalls;
                    // Wrong webhook ID
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: "1312345678902000020",
                        webhookId: OTHER_WEBHOOK_ID,
                        authorId: OTHER_WEBHOOK_ID,
                        authorBot: true,
                        username: "Mingyue",
                        content: 'tl! ja "Hello everyone!"',
                    }));
                    // Wrong channel
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: "1312345678902000021",
                        channelId: OTHER_CHANNEL_ID,
                        webhookId: WEBHOOK_ID,
                        authorBot: true,
                        username: "Mingyue",
                        content: 'tl! ja "Hello everyone!"',
                    }));
                    // Wrong guild
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: "1312345678902000022",
                        guildId: WRONG_GUILD_ID,
                        channelId: MC_CHANNEL_ID,
                        webhookId: WEBHOOK_ID,
                        authorBot: true,
                        username: "Mingyue",
                        content: 'tl! ja "Hello everyone!"',
                    }));
                    assert_1.default.strictEqual(geminiCalls, callsBefore, "Rejected webhook/channel/guild must not call Gemini");
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore, "Rejected webhook/channel/guild must not send");
                    assertZeroMemoryIsolation("Rejected webhook/channel/guild");
                }
                // Case 15: Gemini failure and empty response produce controlled error handling, no unhandled rejection
                {
                    resetIsolationCounters();
                    geminiMode = "throw";
                    const sentBefore = sentPayloads.length;
                    const callsBefore = geminiCalls;
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: "1312345678902000030",
                        username: "Mingyue",
                        authorBot: true,
                        webhookId: WEBHOOK_ID,
                        content: 'tl! id "Hello everyone, welcome to our server!"',
                    }));
                    assert_1.default.strictEqual(geminiCalls, callsBefore + 1);
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore + 1);
                    assert_1.default.strictEqual(sentPayloads[sentPayloads.length - 1].payload.content, translateMinecraftMessage_1.TRANSLATION_FAILURE_MESSAGE);
                    assert_1.default.strictEqual(unhandledRejections.length, 0, "Gemini failure must not produce unhandled rejection");
                    assertZeroMemoryIsolation("Gemini throw fallback");
                    resetIsolationCounters();
                    geminiMode = "empty";
                    yield dispatchViaEventHandler(buildRealWebhookOrHumanMessage({
                        id: "1312345678902000031",
                        username: "Mingyue",
                        authorBot: true,
                        webhookId: WEBHOOK_ID,
                        content: 'tl! id "Hello everyone!"',
                    }));
                    assert_1.default.strictEqual(sentPayloads[sentPayloads.length - 1].payload.content, translateMinecraftMessage_1.TRANSLATION_FAILURE_MESSAGE);
                    assert_1.default.strictEqual(unhandledRejections.length, 0);
                    assertZeroMemoryIsolation("Gemini empty response fallback");
                    geminiMode = "normal";
                }
                // Case 16: Normal Discord human s! behavior remains unchanged through real eventHandler
                {
                    resetIsolationCounters();
                    convoUserIds.length = 0;
                    const sentBefore = sentPayloads.length;
                    const humanMsg = buildRealWebhookOrHumanMessage({
                        id: "1312345678902000040",
                        webhookId: null,
                        authorId: HUMAN_USER_ID,
                        authorBot: false,
                        username: "DiscordHuman",
                        content: "s! Tell me a story about Skyhaven.",
                    });
                    yield dispatchViaEventHandler(humanMsg);
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore + 1);
                    assert_1.default.strictEqual(chatReads, 1, "Human s! must still read ChatMemory");
                    assert_1.default.strictEqual(chatWrites, 1, "Human s! must still write ChatMemory");
                    assert_1.default.strictEqual(retrievalCalls, 1, "Human s! must still retrieve long-term memories");
                    assert_1.default.strictEqual(queuePushes, 1, "Human s! must still queue CognitionQueue");
                    assert_1.default.strictEqual(convoUserIds[0], HUMAN_USER_ID);
                }
                // Case 17: Minecraft webhook s! behavior remains unchanged through real eventHandler
                {
                    resetIsolationCounters();
                    convoUserIds.length = 0;
                    const sentBefore = sentPayloads.length;
                    const mcTalkMsg = buildRealWebhookOrHumanMessage({
                        id: "1312345678902000041",
                        webhookId: WEBHOOK_ID,
                        authorBot: true,
                        username: "Mingyue",
                        content: "s! Where can I find emeralds?",
                    });
                    yield dispatchViaEventHandler(mcTalkMsg);
                    assert_1.default.strictEqual(sentPayloads.length, sentBefore + 1);
                    assert_1.default.strictEqual(chatReads, 1, "Minecraft s! uses isolated ChatMemory read");
                    assert_1.default.strictEqual(chatWrites, 1, "Minecraft s! uses isolated ChatMemory write");
                    assert_1.default.strictEqual(convoUserIds[0], `mc:${GUILD_ID}:name:mingyue`);
                    assert_1.default.strictEqual(retrievalCalls, 0, "Minecraft s! bypasses long-term retrieval");
                    assert_1.default.strictEqual(queuePushes, 0, "Minecraft s! never queues CognitionQueue");
                }
                console.log("✓ Test 4 passed: Realistic discord.js webhook messages through production eventHandler verified for all 17 cases.");
            }
            finally {
                process.off("unhandledRejection", onUnhandledRejection);
                realClient.destroy();
            }
        }
    }
    finally {
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, configCache_1.invalidateGuildConfigCache)(GUILD_ID);
        (0, configCache_1.invalidateGuildConfigCache)(WRONG_GUILD_ID);
        userSchema_1.default.findOne = origUserFindOne;
        seraphinaPrompt_1.genAI.models.generateContent = origGenerateContent;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        chatMemorySchema_1.default.findOne = origChatFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origChatFindOneAndUpdate;
        chatMemorySchema_1.default.create = origChatCreate;
        chatMemorySchema_1.default.updateOne = origChatUpdateOne;
        configSchema_1.default.findOne = origConfigFindOne;
        configSchema_1.default.updateOne = origConfigUpdateOne;
        configSchema_1.default.findOneAndUpdate = origConfigFindOneAndUpdate;
        configSchema_1.default.create = origConfigCreate;
        cognitionQueue_1.CognitionQueue.push = origQueuePush;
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
    console.log("\nAll Minecraft Translation (tl!) Offline Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("Minecraft Translation tests failed:", err);
    process.exit(1);
});
