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
const seraphinaCognitionPrompts_1 = require("../cognition/utils/seraphinaCognitionPrompts");
const handleSeraphinaTalk_1 = __importStar(require("../events/messageCreate/handleSeraphinaTalk"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const configCache_1 = require("../utils/configCache");
const generateSeraphinaConvoReply_1 = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting MEM-002 Cognition & Interaction Context Tests...\n");
    // ============================================================
    // 1. Retrieval Query Tests
    // ============================================================
    {
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.buildRetrievalQuery)("   what weapon do I main?   "), "what weapon do I main?", "buildRetrievalQuery must trim whitespace and return only the user message");
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.buildRetrievalQuery)(""), "", "buildRetrievalQuery must return empty string for empty input");
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.buildRetrievalQuery)("   \n\t  "), "", "buildRetrievalQuery must return empty string for whitespace-only input");
        const query = (0, handleSeraphinaTalk_1.buildRetrievalQuery)("remember my dog Max");
        assert_1.default.ok(!query.includes("Previous Seraphina reply"));
        assert_1.default.ok(!query.includes("Current"));
        assert_1.default.ok(!query.includes("Recent Channel Context"));
        console.log("✓ Retrieval Query tests passed.");
    }
    // ============================================================
    // 2. Speaker Name Fallback Tests
    // ============================================================
    {
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.getSpeakerName)({
            member: { displayName: "GuildNick" },
            author: { displayName: "GlobalName", username: "user_handle" },
        }), "GuildNick", "Must prefer guild member displayName");
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.getSpeakerName)({
            member: null,
            author: { displayName: "GlobalName", username: "user_handle" },
        }), "GlobalName", "Must fall back to author.displayName when member is null");
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.getSpeakerName)({
            member: null,
            author: { username: "user_handle" },
        }), "user_handle", "Must fall back to author.username when displayName is missing");
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.getSpeakerName)({
            member: null,
            author: {},
        }), "Unknown", "Must fall back to Unknown if all names are missing");
        console.log("✓ Speaker Name fallback tests passed.");
    }
    // ============================================================
    // 3. Cognition Interaction Structure & Channel Bounding Tests
    // ============================================================
    {
        // Without channel context
        const noContext = (0, handleSeraphinaTalk_1.buildCognitionInteraction)("Alice", "  I adopted a puppy named Koda today!  ", "  Aww, congrats on Koda!  ", "");
        assert_1.default.ok(noContext.includes("## Current Speaker (Target User)\nAlice"));
        assert_1.default.ok(noContext.includes("## Current User Message\nAlice: I adopted a puppy named Koda today!"));
        assert_1.default.ok(noContext.includes("## Seraphina's Actual Reply\nSeraphina: Aww, congrats on Koda!"));
        assert_1.default.ok(!noContext.includes("Recent Channel Context"), "Must omit Recent Channel Context section when empty");
        assert_1.default.ok(!noContext.includes("Previous Seraphina reply"), "Must never include previous ChatMemory reply");
        // Whitespace-only channel context must also be omitted
        const wsContext = (0, handleSeraphinaTalk_1.buildCognitionInteraction)("Alice", "hello there", "hey!", "   \n  \t  ");
        assert_1.default.ok(!wsContext.includes("Recent Channel Context"));
        // With channel context exceeding 5 lines — keep latest 5 in chronological order
        const eightLines = [
            "Bob : msg 1",
            "Carol : msg 2",
            "Dave : msg 3",
            "Bob : msg 4",
            "Carol : msg 5",
            "Dave : msg 6",
            "Bob : msg 7",
            "Carol : msg 8",
        ].join("\n");
        const withBoundedLines = (0, handleSeraphinaTalk_1.buildCognitionInteraction)("Alice", "yeah I agree with Carol", "Same here, Carol made a good point.", eightLines);
        assert_1.default.ok(withBoundedLines.includes("## Recent Channel Context — Read-Only Background Reference\n"));
        const ctxSection = withBoundedLines.split("## Recent Channel Context — Read-Only Background Reference\n")[1];
        const ctxLines = ctxSection.split("\n");
        assert_1.default.strictEqual(ctxLines.length, handleSeraphinaTalk_1.MAX_COGNITION_CHANNEL_LINES, "Channel context must be capped at 5 lines");
        assert_1.default.deepStrictEqual(ctxLines, [
            "Bob : msg 4",
            "Carol : msg 5",
            "Dave : msg 6",
            "Bob : msg 7",
            "Carol : msg 8",
        ], "Must retain latest 5 lines in chronological order");
        // With channel context exceeding 800 characters
        const longLines = [
            `Bob : ${"a".repeat(300)}`,
            `Carol : ${"b".repeat(300)}`,
            `Dave : ${"c".repeat(300)}`,
            `Eve : ${"d".repeat(300)}`,
        ].join("\n");
        const withBoundedChars = (0, handleSeraphinaTalk_1.buildCognitionInteraction)("Alice", "that makes sense", "Glad it helps.", longLines);
        const charCtxSection = withBoundedChars.split("## Recent Channel Context — Read-Only Background Reference\n")[1];
        assert_1.default.ok(charCtxSection.length <= handleSeraphinaTalk_1.MAX_COGNITION_CHANNEL_CHARS, `Channel context length (${charCtxSection.length}) must not exceed ${handleSeraphinaTalk_1.MAX_COGNITION_CHANNEL_CHARS}`);
        assert_1.default.ok(charCtxSection.includes("Dave : ") && charCtxSection.includes("Eve : "), "Must keep the most recent lines that fit within 800 characters");
        assert_1.default.ok(charCtxSection.indexOf("Dave : ") < charCtxSection.indexOf("Eve : "), "Must preserve chronological order when character-bounded");
        // Single huge line > 800 chars must truncate cleanly while preserving speaker prefix
        const singleHugeLine = `Bob : ${"x".repeat(1200)}`;
        const withHugeLine = (0, handleSeraphinaTalk_1.buildCognitionInteraction)("Alice", "whoa", "That was a long story.", singleHugeLine);
        const hugeCtxSection = withHugeLine.split("## Recent Channel Context — Read-Only Background Reference\n")[1];
        assert_1.default.strictEqual(hugeCtxSection.length, handleSeraphinaTalk_1.MAX_COGNITION_CHANNEL_CHARS);
        assert_1.default.ok(hugeCtxSection.startsWith("Bob : "));
        console.log("✓ Cognition Interaction structure & bounding tests passed.");
    }
    // ============================================================
    // 4. Queue Eligibility Tests
    // ============================================================
    {
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("", "Valid reply", false), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("   ", "Valid reply", false), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("hi", "Hey!", true), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("I main halberd", "", false), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("I main halberd", "   \n ", false), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("I main halberd", generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY, false), false);
        assert_1.default.strictEqual((0, handleSeraphinaTalk_1.shouldQueueCognition)("I main halberd", "Halberd is awesome!", false), true);
        console.log("✓ Queue eligibility tests passed.");
    }
    // ============================================================
    // 5. Speaker Attribution Rules in All 5 Cognition Prompts
    // ============================================================
    {
        const allPrompts = [
            seraphinaCognitionPrompts_1.memoryEvaluationPrompt,
            seraphinaCognitionPrompts_1.episodicMemoryExtractorPrompt,
            seraphinaCognitionPrompts_1.semanticMemoryExtractorPrompt,
            seraphinaCognitionPrompts_1.relationshipMemoryExtractorPrompt,
            seraphinaCognitionPrompts_1.reflectionMemoryExtractorPrompt,
        ];
        for (const prompt of allPrompts) {
            assert_1.default.ok(prompt.includes("## Speaker Attribution Rules"), "Every cognition prompt must contain ## Speaker Attribution Rules");
            assert_1.default.ok(prompt.includes("Current Speaker (Target User)"), "Every cognition prompt must reference Current Speaker (Target User)");
            assert_1.default.ok(prompt.includes("Recent Channel Context — Read-Only Background Reference"), "Every cognition prompt must reference Recent Channel Context — Read-Only Background Reference");
        }
        console.log("✓ Speaker Attribution Rules verified across all 5 cognition prompts.");
    }
    // ============================================================
    // 6. End-to-End Queue Delivery Gate & Retrieval Isolation Tests
    // ============================================================
    const TEST_GUILD_ID = "guild_mem002_test";
    const BOT_ID = "bot_seraphina_mem002";
    const origFindOne = chatMemorySchema_1.default.findOne;
    const origFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    cognitionQueue_1.CognitionQueue.length = 0;
    (0, configCache_1.setCachedGuildConfig)(TEST_GUILD_ID, {
        serverID: TEST_GUILD_ID,
        moodConfig: { seraphinaMood: "serene" },
    });
    const makeFakeMessage = (content, sendImpl, recentMessages = []) => {
        const map = new Map();
        // Discord returns newest-first before handler reverses
        for (const m of [...recentMessages].reverse()) {
            map.set(m.id, m);
        }
        return {
            id: "msg_current_1",
            content,
            guild: { id: TEST_GUILD_ID },
            author: {
                id: "user_alice_mem002",
                displayName: "AliceGlobal",
                username: "alice_user",
            },
            member: { displayName: "AliceNick" },
            attachments: new Map(),
            channel: {
                type: discord_js_1.ChannelType.GuildText,
                messages: {
                    fetch: () => __awaiter(void 0, void 0, void 0, function* () { return map; }),
                },
                send: sendImpl,
            },
        };
    };
    const fakeClient = { user: { id: BOT_ID } };
    try {
        // 6A: Cognition NOT queued before Discord delivery, IS queued after delivery,
        // retrieval receives ONLY userMsg (never legacy Toram ChatMemory tail)
        {
            cognitionQueue_1.CognitionQueue.length = 0;
            const embeddedTexts = [];
            let queueLengthDuringSend = -1;
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    userID: "user_alice_mem002",
                    messages: [
                        {
                            role: "model",
                            content: "**Legacy Toram Guide** MP Cost: 400...",
                            timeStamp: Date.now() - 5000,
                        },
                    ],
                });
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    userID: "user_alice_mem002",
                    messages: [],
                });
            });
            seraphinaPrompt_1.genAI.models.embedContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                embeddedTexts.push(req.contents);
                // Return undefined embeddings so Qdrant/Mongo retrieval calls are skipped cleanly
                return { embeddings: undefined };
            });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    return ({
                        text: "That halberd build sounds super fun!",
                    });
                }),
            });
            const msg = makeFakeMessage("s! I just switched to halberd main today", () => __awaiter(void 0, void 0, void 0, function* () {
                queueLengthDuringSend = cognitionQueue_1.CognitionQueue.length;
            }), [
                {
                    id: "msg_bob_1",
                    author: { id: "user_bob_1", username: "bob" },
                    member: { displayName: "Bob" },
                    content: "Anyone switching weapons this week?",
                    createdTimestamp: Date.now() - 2000,
                },
            ]);
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, msg);
            assert_1.default.deepStrictEqual(embeddedTexts, ["I just switched to halberd main today"], "Retrieval query must contain ONLY trimmed userMsg (no legacy Toram reply or channel context)");
            assert_1.default.strictEqual(queueLengthDuringSend, 0, "Cognition must NOT be queued before channel.send() finishes");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 1, "Cognition must be queued after successful reply and Discord delivery");
            const job = cognitionQueue_1.CognitionQueue[0];
            assert_1.default.strictEqual(job.userId, "user_alice_mem002");
            assert_1.default.ok(job.interaction.includes("## Current Speaker (Target User)\nAliceNick"));
            assert_1.default.ok(job.interaction.includes("## Current User Message\nAliceNick: I just switched to halberd main today"));
            assert_1.default.ok(job.interaction.includes("## Seraphina's Actual Reply\nSeraphina: That halberd build sounds super fun!"));
            assert_1.default.ok(job.interaction.includes("## Recent Channel Context — Read-Only Background Reference\nBob : Anyone switching weapons this week?"));
            assert_1.default.ok(!job.interaction.includes("Legacy Toram Guide"), "Legacy ChatMemory reply must never appear in cognition payload");
            console.log("✓ Delivery gate 1 passed: Cognition queued only after channel.send() with clean retrieval and actual reply.");
        }
        // 6B: Cognition NOT queued when channel.send() throws/fails
        {
            cognitionQueue_1.CognitionQueue.length = 0;
            const msg = makeFakeMessage("s! I started learning Rust this week", () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Simulated Discord send failure");
            }));
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, msg);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Cognition must NOT be queued when channel.send() fails");
            console.log("✓ Delivery gate 2 passed: Cognition not queued when Discord delivery fails.");
        }
        // 6C: Cognition NOT queued when Gemini returns fallback error reply
        {
            cognitionQueue_1.CognitionQueue.length = 0;
            let sentContent = "";
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Simulated Gemini outage");
                }),
            });
            const msg = makeFakeMessage("s! My birthday is next Friday", (payload) => __awaiter(void 0, void 0, void 0, function* () {
                sentContent = payload.content;
            }));
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, msg);
            assert_1.default.strictEqual(sentContent, generateSeraphinaConvoReply_1.CONVO_FALLBACK_REPLY);
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Cognition must NOT be queued for CONVO_FALLBACK_REPLY");
            console.log("✓ Delivery gate 3 passed: Cognition not queued when Gemini returns fallback error.");
        }
        // 6D: Empty ("s!") and trivial ("s! hi") messages skip embedding retrieval and do NOT queue cognition
        {
            cognitionQueue_1.CognitionQueue.length = 0;
            let embedCalls = 0;
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                embedCalls++;
                return { embeddings: undefined };
            });
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "Hey there!" }); }),
            });
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage("s!   ", () => __awaiter(void 0, void 0, void 0, function* () { })));
            yield (0, handleSeraphinaTalk_1.default)(fakeClient, makeFakeMessage("s! hi", () => __awaiter(void 0, void 0, void 0, function* () { })));
            assert_1.default.strictEqual(embedCalls, 0, "Empty and trivial messages must skip embedding/Qdrant retrieval");
            assert_1.default.strictEqual(cognitionQueue_1.CognitionQueue.length, 0, "Empty and trivial messages must NOT be queued for cognition");
            console.log("✓ Delivery gate 4 passed: Empty and trivial messages skip retrieval and cognition queue.");
        }
    }
    finally {
        cognitionQueue_1.CognitionQueue.length = 0;
        (0, configCache_1.invalidateGuildConfigCache)(TEST_GUILD_ID);
        chatMemorySchema_1.default.findOne = origFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
    }
    console.log("\nAll MEM-002 Cognition & Interaction Context Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("MEM-002 tests failed:", err);
    process.exit(1);
});
