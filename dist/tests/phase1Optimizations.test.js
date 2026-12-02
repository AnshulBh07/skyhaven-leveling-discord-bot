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
const memoryEvaluation_1 = require("../cognition/utils/memoryEvaluation");
const openai_1 = require("../cognition/utils/openai");
const memoryExtractors_1 = require("../cognition/vector/memoryExtractors");
const qdrant_1 = require("../cognition/vector/qdrant");
const retrieveMemories_1 = require("../cognition/vector/retrieveMemories");
const runCognition_1 = require("../cognition/vector/runCognition");
const handleSeraphinaTalk_1 = __importDefault(require("../events/messageCreate/handleSeraphinaTalk"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const configCache_1 = require("../utils/configCache");
const generateSeraphinaConvoReply_1 = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    console.log("Starting Phase 1 Conservative Optimisation Regression Tests...\n");
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origQdrantSearch = qdrant_1.qdrant.search;
    const origQdrantUpsert = qdrant_1.qdrant.upsert;
    const origEpiFind = episodicMemorySchema_1.default.find;
    const origSemFind = semanticMemorySchema_1.default.find;
    const origSemFindOne = semanticMemorySchema_1.default.findOne;
    const origSemCreate = semanticMemorySchema_1.default.create;
    const origRelFindOne = relationshipStateSchema_1.default.findOne;
    const origRefFind = reflectiveMemorySchema_1.default.find;
    const origChatFindOne = chatMemorySchema_1.default.findOne;
    const origChatFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origOpenAiParse = openai_1.openai.responses.parse;
    const TEST_GUILD_ID = "guild_phase1_opt_test";
    const BOT_ID = "bot_phase1_opt_test";
    try {
        // ============================================================
        // 1. Empty Qdrant results skip MongoDB hydration & emit no empty headings
        // ============================================================
        {
            let epiFindCalls = 0;
            let semFindCalls = 0;
            const capturedQdrantFilters = [];
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: [{ values: new Array(768).fill(0.2) }],
                });
            });
            qdrant_1.qdrant.search = (collection, opts) => __awaiter(void 0, void 0, void 0, function* () {
                capturedQdrantFilters.push({ collection, filter: opts.filter });
                return [];
            });
            episodicMemorySchema_1.default.find = () => {
                epiFindCalls++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            semanticMemorySchema_1.default.find = () => {
                semFindCalls++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            relationshipStateSchema_1.default.findOne = () => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }),
            });
            reflectiveMemorySchema_1.default.find = () => ({
                sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
            });
            const result = yield (0, retrieveMemories_1.retriveRelatedMemories)("hello world", "user_empty_1");
            assert_1.default.strictEqual(epiFindCalls, 0, "EpisodicMemoryModel.find must be skipped when Qdrant returns no vector IDs");
            assert_1.default.strictEqual(semFindCalls, 0, "SemanticMemoryModel.find must be skipped when Qdrant returns no vector IDs");
            assert_1.default.strictEqual(capturedQdrantFilters.length, 2, "Both Qdrant collections must still be searched");
            for (const qf of capturedQdrantFilters) {
                assert_1.default.deepStrictEqual(qf.filter, {
                    must: [{ key: "userID", match: { value: "user_empty_1" } }],
                });
            }
            assert_1.default.strictEqual(result, "", "Empty memory results must return empty string with no empty headings");
            assert_1.default.ok(!result.includes("## Relevant Experiences"));
            assert_1.default.ok(!result.includes("## Known Truths"));
            console.log("✓ Test 1 passed: Empty Qdrant results skip MongoDB hydration and emit no empty headings.");
        }
        // ============================================================
        // 2. Qdrant hits that resolve to 0 active MongoDB docs emit no empty headings
        // ============================================================
        {
            let epiFindCalls = 0;
            let semFindCalls = 0;
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: [{ values: new Array(768).fill(0.2) }],
                });
            });
            qdrant_1.qdrant.search = (collection) => __awaiter(void 0, void 0, void 0, function* () {
                return [
                    {
                        id: `${collection}_stale_1`,
                        score: 0.8,
                        payload: { userID: "user_stale_1", type: collection === "semantic_memories" ? "semantic" : "episodic" },
                    },
                ];
            });
            episodicMemorySchema_1.default.find = () => {
                epiFindCalls++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            semanticMemorySchema_1.default.find = () => {
                semFindCalls++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            relationshipStateSchema_1.default.findOne = () => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }),
            });
            reflectiveMemorySchema_1.default.find = () => ({
                sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
            });
            const result = yield (0, retrieveMemories_1.retriveRelatedMemories)("any query", "user_stale_1");
            assert_1.default.strictEqual(epiFindCalls, 1);
            assert_1.default.strictEqual(semFindCalls, 1);
            assert_1.default.strictEqual(result, "", "Zero hydrated memories must produce empty string and no empty headings");
            console.log("✓ Test 2 passed: Zero hydrated active memories emit no empty headings.");
        }
        // ============================================================
        // 3. Non-empty semantic-only retrieval omits empty episodic heading and preserves semantic formatting
        // ============================================================
        {
            let epiFindCalls = 0;
            let semFindCalls = 0;
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: [{ values: new Array(768).fill(0.2) }],
                });
            });
            qdrant_1.qdrant.search = (collection) => __awaiter(void 0, void 0, void 0, function* () {
                if (collection === "episodic_memories")
                    return [];
                return [
                    {
                        id: "vec_sem_only_1",
                        score: 0.85,
                        payload: { userID: "user_sem_only", type: "semantic" },
                    },
                ];
            });
            episodicMemorySchema_1.default.find = () => {
                epiFindCalls++;
                return { lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) };
            };
            semanticMemorySchema_1.default.find = () => {
                semFindCalls++;
                return {
                    lean: () => __awaiter(void 0, void 0, void 0, function* () {
                        return [
                            {
                                memoryVersion: 1,
                                source: "direct_statement",
                                category: "preference",
                                statement: "User prefers teal.",
                                confidence: 0.95,
                                stability: 0.8,
                                significance: 0.7,
                                topics: ["colour"],
                                relatedEntities: [],
                                emotionalIntensity: 0,
                                recallStrength: 0.8,
                                user_id: "user_sem_only",
                                createdAt: 1750000000000,
                                updatedAt: 1750000000000,
                                times_recalled: 0,
                                vector_embed_id: "vec_sem_only_1",
                                isActive: true,
                            },
                        ];
                    }),
                };
            };
            relationshipStateSchema_1.default.findOne = () => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }),
            });
            reflectiveMemorySchema_1.default.find = () => ({
                sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
            });
            const result = yield (0, retrieveMemories_1.retriveRelatedMemories)("favourite colour?", "user_sem_only");
            assert_1.default.strictEqual(epiFindCalls, 0, "Empty episodic Qdrant hits must skip EpisodicMemoryModel.find");
            assert_1.default.strictEqual(semFindCalls, 1, "Non-empty semantic Qdrant hits must query SemanticMemoryModel.find");
            assert_1.default.ok(!result.includes("## Relevant Experiences"), "Empty episodic section must be omitted");
            assert_1.default.ok(result.includes("## Known Truths"), "Non-empty semantic heading must be preserved");
            assert_1.default.ok(result.includes("User prefers teal."), "Non-empty semantic statement must be preserved");
            console.log("✓ Test 3 passed: Non-empty retrieval preserves headings/content while omitting empty sections.");
        }
        // ============================================================
        // 4. generateSeraphinaConvoReply ChatMemory read behaviour (null vs doc vs omitted)
        // ============================================================
        {
            let findOneCalls = 0;
            const capturedHistories = [];
            chatMemorySchema_1.default.findOne = (filter) => __awaiter(void 0, void 0, void 0, function* () {
                findOneCalls++;
                if (filter.userID === "user_omitted_arg") {
                    return {
                        userID: "user_omitted_arg",
                        messages: [
                            { role: "user", content: "Prior user turn", timeStamp: 100 },
                            { role: "model", content: "Prior model turn", timeStamp: 200 },
                        ],
                    };
                }
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    userID: "any",
                    messages: [],
                });
            });
            seraphinaPrompt_1.genAI.chats.create = (opts) => {
                capturedHistories.push(opts.history);
                return {
                    sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Natural reply." }); }),
                };
            };
            // 4A: Explicit null supplied by caller -> 0 ChatMemory.findOne calls
            findOneCalls = 0;
            yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_explicit_null", "Hello!", "", "", null);
            assert_1.default.strictEqual(findOneCalls, 0, "Passing explicit null as existingMemory must NOT trigger a second ChatMemory.findOne query");
            assert_1.default.deepStrictEqual(capturedHistories[capturedHistories.length - 1], []);
            // 4B: Existing document supplied by caller -> 0 ChatMemory.findOne calls
            findOneCalls = 0;
            yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_existing_doc", "Hello again!", "", "", {
                userID: "user_existing_doc",
                messages: [
                    { role: "user", content: "First", timeStamp: 10 },
                    { role: "model", content: "Reply", timeStamp: 20 },
                ],
            });
            assert_1.default.strictEqual(findOneCalls, 0, "Passing an existing ChatMemory document must NOT trigger ChatMemory.findOne");
            assert_1.default.strictEqual(capturedHistories[capturedHistories.length - 1].length, 2);
            // 4C: Argument omitted (undefined) -> preserves original ChatMemory.findOne lookup
            findOneCalls = 0;
            yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_omitted_arg", "Remember last turn?", "", "");
            assert_1.default.strictEqual(findOneCalls, 1, "Omitting existingMemory must preserve the ChatMemory.findOne lookup");
            const omittedHistory = capturedHistories[capturedHistories.length - 1];
            assert_1.default.strictEqual(omittedHistory.length, 2);
            assert_1.default.strictEqual((_b = (_a = omittedHistory[0].parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text, "Prior user turn");
            console.log("✓ Test 4 passed: generateSeraphinaConvoReply distinguishes null, document, and omitted existingMemory.");
        }
        // ============================================================
        // 5. handleSeraphinaTalk queries ChatMemory only ONCE for a brand-new user (null) & runs concurrently
        // ============================================================
        {
            cognitionQueue_1.CognitionQueue.length = 0;
            (0, configCache_1.setCachedGuildConfig)(TEST_GUILD_ID, {
                serverID: TEST_GUILD_ID,
                moodConfig: { seraphinaMood: "serene" },
            });
            let findOneCalls = 0;
            let chatFindOnePending = false;
            let fetchStartedWhileChatPending = false;
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                findOneCalls++;
                chatFindOnePending = true;
                yield new Promise((r) => setTimeout(r, 15));
                chatFindOnePending = false;
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    userID: "user_new_concurrent",
                    messages: [],
                });
            });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: undefined,
                });
            });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Welcome to Skyhaven!" }); }),
            });
            const fakeMsg = {
                id: "msg_phase1_new_1",
                content: "s! I just joined the guild today",
                guild: { id: TEST_GUILD_ID },
                author: { id: "user_new_concurrent", username: "newbie" },
                member: { displayName: "Newbie" },
                attachments: new Map(),
                channel: {
                    type: discord_js_1.ChannelType.GuildText,
                    messages: {
                        fetch: () => __awaiter(void 0, void 0, void 0, function* () {
                            if (chatFindOnePending) {
                                fetchStartedWhileChatPending = true;
                            }
                            return new Map();
                        }),
                    },
                    send: () => __awaiter(void 0, void 0, void 0, function* () { }),
                },
            };
            yield (0, handleSeraphinaTalk_1.default)({ user: { id: BOT_ID } }, fakeMsg);
            assert_1.default.strictEqual(findOneCalls, 1, "handleSeraphinaTalk must query ChatMemory.findOne exactly once even when user has no existing document (null)");
            assert_1.default.strictEqual(fetchStartedWhileChatPending, true, "ChatMemory.findOne must run concurrently with channel.messages.fetch / retrieval");
            cognitionQueue_1.CognitionQueue.length = 0;
            console.log("✓ Test 5 passed: handleSeraphinaTalk queries ChatMemory once (even when null) and runs concurrently.");
        }
        // ============================================================
        // 6. Cognition evaluation -> extraction order remains separate & incomplete responses are rejected safely
        // ============================================================
        {
            const callSequence = [];
            openai_1.openai.responses.parse = (req) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b;
                const schemaName = ((_b = (_a = req === null || req === void 0 ? void 0 : req.text) === null || _a === void 0 ? void 0 : _a.format) === null || _b === void 0 ? void 0 : _b.name) || "unknown";
                callSequence.push(schemaName);
                if (schemaName === "memory_evaluation") {
                    return {
                        status: "completed",
                        incomplete_details: null,
                        output_parsed: {
                            shouldCreateMemory: true,
                            reason: "User stated a durable preference",
                            memoryTypes: {
                                episodic: false,
                                semantic: true,
                                relationship: false,
                                reflectionCandidate: false,
                            },
                            emotionalSignificance: 0.1,
                            narrativeSignificance: 0.2,
                            relationshipSignificance: 0.1,
                        },
                    };
                }
                if (schemaName === "semantic_memory") {
                    return {
                        status: "completed",
                        incomplete_details: null,
                        output_parsed: {
                            category: "preference",
                            source: "direct_statement",
                            statement: "User prefers katana builds.",
                            confidence: 0.9,
                            stability: 0.8,
                            significance: 0.7,
                            topics: ["toram", "katana"],
                            relatedEntities: ["katana"],
                            emotionalIntensity: 0.1,
                            recallStrength: 0.7,
                        },
                    };
                }
                return { status: "completed", output_parsed: null };
            });
            relationshipStateSchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () { return null; });
            semanticMemorySchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
            semanticMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
            semanticMemorySchema_1.default.create = (doc) => __awaiter(void 0, void 0, void 0, function* () { return (Object.assign({ _id: "sem_doc_1" }, doc)); });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: [{ values: new Array(768).fill(0.1) }],
                });
            });
            qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () { return []; });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () { return ({ status: "ok" }); });
            yield (0, runCognition_1.runCognition)("## Current Speaker (Target User)\nAlice\n\n## Current User Message\nAlice: I prefer katana builds.\n\n## Seraphina's Actual Reply\nSeraphina: Katana is stylish!", "user_cog_order_1", "interaction_order_1");
            assert_1.default.deepStrictEqual(callSequence, ["memory_evaluation", "semantic_memory"], "Cognition must keep evaluation and extraction as separate calls in original order");
            // Incomplete response safety checks across evaluator and all 4 extractors
            openai_1.openai.responses.parse = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    status: "incomplete",
                    incomplete_details: { reason: "max_output_tokens" },
                    output_parsed: { shouldCreateMemory: true, statement: "Partial truncated output" },
                });
            });
            assert_1.default.strictEqual(yield (0, memoryEvaluation_1.evaluateMemory)("test"), undefined);
            assert_1.default.strictEqual(yield (0, memoryExtractors_1.extractSemanticMemory)("test"), undefined);
            assert_1.default.strictEqual(yield (0, memoryExtractors_1.extractEpisodicMemory)("test"), undefined);
            assert_1.default.strictEqual(yield (0, memoryExtractors_1.extractRelationshipMemory)("test", "old"), undefined);
            assert_1.default.strictEqual(yield (0, memoryExtractors_1.extractReflectionMemory)("test"), undefined);
            console.log("✓ Test 6 passed: Evaluation -> extraction order preserved and incomplete responses safely rejected.");
        }
        // ============================================================
        // 7. Schema-level index declarations verified (non-unique, non-conflicting)
        // ============================================================
        {
            const semIndexes = semanticMemorySchema_1.default.schema.indexes();
            const hasSemIdempotency = semIndexes.some(([fields, opts]) => fields.user_id === 1 &&
                fields.processedInteractionIds === 1 &&
                !(opts === null || opts === void 0 ? void 0 : opts.unique));
            const hasSemUserVec = semIndexes.some(([fields, opts]) => fields.user_id === 1 &&
                fields.vector_embed_id === 1 &&
                !(opts === null || opts === void 0 ? void 0 : opts.unique));
            assert_1.default.strictEqual(hasSemIdempotency, true, "SemanticMemorySchema must declare non-unique { user_id: 1, processedInteractionIds: 1 }");
            assert_1.default.strictEqual(hasSemUserVec, true, "SemanticMemorySchema must declare non-unique { user_id: 1, vector_embed_id: 1 }");
            const epiIndexes = episodicMemorySchema_1.default.schema.indexes();
            const hasEpiUserVec = epiIndexes.some(([fields, opts]) => fields.user_id === 1 &&
                fields.vector_embed_id === 1 &&
                !(opts === null || opts === void 0 ? void 0 : opts.unique));
            assert_1.default.strictEqual(hasEpiUserVec, true, "EpisodicMemorySchema must declare non-unique { user_id: 1, vector_embed_id: 1 }");
            console.log("✓ Test 7 passed: Non-unique compound schema index declarations verified.");
        }
    }
    finally {
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, configCache_1.invalidateGuildConfigCache)(TEST_GUILD_ID);
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        qdrant_1.qdrant.search = origQdrantSearch;
        qdrant_1.qdrant.upsert = origQdrantUpsert;
        episodicMemorySchema_1.default.find = origEpiFind;
        semanticMemorySchema_1.default.find = origSemFind;
        semanticMemorySchema_1.default.findOne = origSemFindOne;
        semanticMemorySchema_1.default.create = origSemCreate;
        relationshipStateSchema_1.default.findOne = origRelFindOne;
        reflectiveMemorySchema_1.default.find = origRefFind;
        chatMemorySchema_1.default.findOne = origChatFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origChatFindOneAndUpdate;
        openai_1.openai.responses.parse = origOpenAiParse;
    }
    console.log("\nAll Phase 1 Conservative Optimisation Regression Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("Phase 1 regression tests failed:", err);
    process.exit(1);
});
