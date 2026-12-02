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
const axios_1 = __importDefault(require("axios"));
const fs_1 = __importDefault(require("fs"));
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
const chatMemoryUtils_1 = require("../utils/chatMemoryUtils");
const generateCommandQueryReply_1 = require("../utils/LLMUtils/generateCommandQueryReply");
const generateSeraphinaConvoReply_1 = require("../utils/LLMUtils/generateSeraphinaConvoReply");
const generateToramKnowledgeReply_1 = require("../utils/LLMUtils/generateToramKnowledgeReply");
const seraphinaImageAnalysis_1 = require("../utils/LLMUtils/seraphinaImageAnalysis");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const createInMemoryStore = (initialDocs = {}, options = {}) => {
    const docs = new Map();
    for (const [userID, msgs] of Object.entries(initialDocs)) {
        docs.set(userID, [...msgs]);
    }
    let upsertCalls = 0;
    const calls = [];
    const findOneAndUpdate = (filter, update, opts) => __awaiter(void 0, void 0, void 0, function* () {
        calls.push({ filter, update, options: opts });
        const userID = filter.userID;
        const each = update.$push.messages.$each;
        const slice = update.$push.messages.$slice;
        if (opts === null || opts === void 0 ? void 0 : opts.upsert) {
            upsertCalls++;
            if (options.simulateDuplicateKeyOnSecondUpsert &&
                upsertCalls === 2) {
                const dupErr = new Error("E11000 duplicate key error collection");
                dupErr.code = 11000;
                throw dupErr;
            }
        }
        const existing = docs.get(userID);
        if (!existing) {
            if (!(opts === null || opts === void 0 ? void 0 : opts.upsert)) {
                return null;
            }
            const next = [...each].slice(slice);
            docs.set(userID, next);
            return { userID, messages: [...next] };
        }
        const next = [...existing, ...each].slice(slice);
        docs.set(userID, next);
        return { userID, messages: [...next] };
    });
    return { docs, calls, findOneAndUpdate };
};
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting ChatMemory Integrity & Concurrency Tests...\n");
    // ============================================================
    // 1. History Sanitization Tests
    // ============================================================
    // Scenario 1: Valid alternating history remains unchanged and input is not mutated
    {
        const raw = [
            { role: "user", content: "Hello Seraphina", timeStamp: 1000 },
            { role: "model", content: "Hey there.", timeStamp: 2000 },
            { role: "user", content: "How is Skyhaven?", timeStamp: 3000 },
            { role: "model", content: "Peaceful today.", timeStamp: 4000 },
        ];
        const snapshot = JSON.stringify(raw);
        const sanitized = (0, chatMemoryUtils_1.sanitizeChatHistory)(raw);
        assert_1.default.strictEqual(sanitized.length, 4, "Valid alternating history must keep all 4 turns");
        assert_1.default.deepStrictEqual(sanitized.map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "Hello Seraphina"],
            ["model", "Hey there."],
            ["user", "How is Skyhaven?"],
            ["model", "Peaceful today."],
        ]);
        assert_1.default.strictEqual(JSON.stringify(raw), snapshot, "Sanitizer must not mutate original messages array");
        console.log("✓ Sanitization 1 passed: Valid alternating history preserved without mutating input.");
    }
    // Scenario 2: Legacy consecutive model turns (e.g. orphaned Toram replies)
    {
        const raw = [
            { role: "user", content: "Hi!" },
            { role: "model", content: "Hey, good to see you." },
            { role: "model", content: "**Garyou Tensei** MP Cost: 100..." },
            { role: "model", content: "**Tenryu Ransei** MP Cost: 300..." },
            { role: "user", content: "What's up?" },
            { role: "model", content: "Just watching the guild." },
        ];
        const sanitized = (0, chatMemoryUtils_1.sanitizeChatHistory)(raw);
        assert_1.default.deepStrictEqual(sanitized.map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "Hi!"],
            ["model", "Hey, good to see you."],
            ["user", "What's up?"],
            ["model", "Just watching the guild."],
        ], "Consecutive model turns must drop orphaned extra model turns while keeping valid pairs");
        console.log("✓ Sanitization 2 passed: Legacy consecutive model turns cleaned while preserving valid exchanges.");
    }
    // Scenario 3: Model-first history
    {
        const raw = [
            { role: "model", content: "Orphan Toram reply at start" },
            { role: "user", content: "Remember me?" },
            { role: "model", content: "Of course I do." },
        ];
        const sanitized = (0, chatMemoryUtils_1.sanitizeChatHistory)(raw);
        assert_1.default.deepStrictEqual(sanitized.map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "Remember me?"],
            ["model", "Of course I do."],
        ], "Leading model turns must be dropped so history starts with user");
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)([{ role: "model", content: "Only model" }]), [], "Model-only history must sanitize to empty array");
        console.log("✓ Sanitization 3 passed: Model-first history starts with user.");
    }
    // Scenario 4: Trailing orphan user turn & consecutive user turns
    {
        const rawTrailing = [
            { role: "user", content: "First question" },
            { role: "model", content: "First answer" },
            { role: "user", content: "Unanswered user turn" },
        ];
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)(rawTrailing).map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "First question"],
            ["model", "First answer"],
        ], "Trailing orphan user turn must be removed so history ends with model");
        const rawConsecUsers = [
            { role: "user", content: "First question" },
            { role: "model", content: "First answer" },
            { role: "user", content: "Unanswered follow-up" },
            { role: "user", content: "Actual paired question" },
            { role: "model", content: "Answer to actual question" },
        ];
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)(rawConsecUsers).map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "First question"],
            ["model", "First answer"],
            ["user", "Actual paired question"],
            ["model", "Answer to actual question"],
        ], "Consecutive user turns must keep the latest paired user message");
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)([{ role: "user", content: "Alone" }]), []);
        console.log("✓ Sanitization 4 passed: Trailing orphan and consecutive user turns handled cleanly.");
    }
    // Scenario 5: Invalid roles, empty content, and null/empty inputs
    {
        const raw = [
            { role: "system", content: "Internal system note" },
            { role: "user", content: "   " },
            { role: "model", content: "Reply to empty caption" },
            { role: "user", content: "Valid user message" },
            { role: "assistant", content: "Wrong role name" },
            { role: "model", content: "Valid model reply" },
            { role: "user", content: "" },
            { role: "model", content: undefined },
        ];
        const sanitized = (0, chatMemoryUtils_1.sanitizeChatHistory)(raw);
        assert_1.default.deepStrictEqual(sanitized.map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
            ["user", "Valid user message"],
            ["model", "Valid model reply"],
        ], "Invalid roles and empty content must be filtered while preserving valid turns");
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)(null), []);
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)(undefined), []);
        assert_1.default.deepStrictEqual((0, chatMemoryUtils_1.sanitizeChatHistory)([]), []);
        console.log("✓ Sanitization 5 passed: Invalid roles, empty content, and null inputs handled cleanly.");
    }
    // ============================================================
    // 2. Writer Behavior Tests (Direct Production Functions)
    // ============================================================
    const origFindOne = chatMemorySchema_1.default.findOne;
    const origFindOneAndUpdate = chatMemorySchema_1.default.findOneAndUpdate;
    const origSave = chatMemorySchema_1.default.prototype.save;
    const origChatsCreate = seraphinaPrompt_1.genAI.chats.create;
    const origGenerateContent = seraphinaPrompt_1.genAI.models.generateContent;
    const origAxiosGet = axios_1.default.get;
    const origReadFileSync = fs_1.default.readFileSync;
    try {
        // Scenario 6: Toram query performs ZERO ChatMemory reads or writes
        {
            let findOneCount = 0;
            let updateCount = 0;
            let saveCount = 0;
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                findOneCount++;
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                updateCount++;
                return null;
            });
            chatMemorySchema_1.default.prototype.save = () => __awaiter(void 0, void 0, void 0, function* () {
                saveCount++;
                return null;
            });
            fs_1.default.readFileSync = () => Buffer.from("%PDF-1.4 dummy");
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    text: "**Garyou Tensei** costs 100 MP.",
                });
            });
            const reply = yield (0, generateToramKnowledgeReply_1.generateToramReply)("user_toram_1", "serene", "what is garyou tensei", null);
            assert_1.default.strictEqual(reply, "**Garyou Tensei** costs 100 MP.");
            assert_1.default.strictEqual(findOneCount, 0, "Toram must perform 0 ChatMemory.findOne calls");
            assert_1.default.strictEqual(updateCount, 0, "Toram must perform 0 ChatMemory.findOneAndUpdate calls");
            assert_1.default.strictEqual(saveCount, 0, "Toram must perform 0 ChatMemory.save calls");
            console.log("✓ Writer 1 passed: generateToramReply performs zero ChatMemory reads and writes.");
        }
        // Scenario 7: Command query sends current message ONCE, sanitizes history, appends [user, model] atomically with cap 10
        {
            const fullTenTurns = [];
            for (let i = 1; i <= 5; i++) {
                fullTenTurns.push({ role: "user", content: `old u${i}`, timeStamp: i * 1000 });
                fullTenTurns.push({ role: "model", content: `old m${i}`, timeStamp: i * 1000 + 500 });
            }
            const store = createInMemoryStore({ user_cmd_1: fullTenTurns });
            let capturedHistory = [];
            let sentMessages = [];
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    userID: "user_cmd_1",
                    messages: [...(store.docs.get("user_cmd_1") || [])],
                });
            });
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            seraphinaPrompt_1.genAI.chats.create = (opts) => {
                capturedHistory = opts.history;
                return {
                    sendMessage: (arg) => __awaiter(void 0, void 0, void 0, function* () {
                        sentMessages.push(arg.message);
                        return { text: "Use /raid start to schedule a raid." };
                    }),
                };
            };
            const dummyCmd = {
                name: "/raid start",
                aliases: ["raid"],
                category: "raids",
                usage: "/raid start",
                description: "Starts a raid",
                examples: ["/raid start"],
                notes: "",
            };
            const reply = yield (0, generateCommandQueryReply_1.generateCommandQueryReply)("how do i start a raid?", dummyCmd, "serene", "user_cmd_1");
            assert_1.default.strictEqual(reply, "Use /raid start to schedule a raid.");
            assert_1.default.strictEqual(capturedHistory.length, 10, "History should contain prior 10 turns");
            assert_1.default.strictEqual(capturedHistory[0].role, "user", "History must start with user even at cap 10");
            assert_1.default.strictEqual(capturedHistory[capturedHistory.length - 1].role, "model", "History must end with model");
            assert_1.default.ok(!capturedHistory.some((h) => { var _a, _b; return ((_b = (_a = h.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text) === "how do i start a raid?"; }), "Current user message must NOT be pre-pushed into history");
            assert_1.default.deepStrictEqual(sentMessages, ["how do i start a raid?"], "Current message must be sent exactly once");
            const saved = store.docs.get("user_cmd_1");
            assert_1.default.strictEqual(saved.length, chatMemoryUtils_1.CHAT_MEMORY_MAX_HISTORY, "History must stay capped at 10");
            assert_1.default.strictEqual(saved[saved.length - 2].role, "user");
            assert_1.default.strictEqual(saved[saved.length - 2].content, "how do i start a raid?");
            assert_1.default.strictEqual(saved[saved.length - 1].role, "model");
            assert_1.default.strictEqual(saved[saved.length - 1].content, "Use /raid start to schedule a raid.");
            assert_1.default.strictEqual(store.calls[0].update.$push.messages.$slice, -10);
            console.log("✓ Writer 2 passed: generateCommandQueryReply sends message once and appends atomically (cap 10).");
        }
        // Scenario 8: Image analysis stores "[Shared an image]" for captionless images, never empty content, and respects cap 10
        {
            const store = createInMemoryStore();
            let findOneCount = 0;
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () {
                findOneCount++;
                return null;
            });
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            axios_1.default.get = () => __awaiter(void 0, void 0, void 0, function* () { return ({ data: Buffer.from("fake-image-bytes") }); });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    text: "Nice Toram screenshot!",
                });
            });
            const fakeAttachment = {
                url: "https://example.com/pic.png",
                contentType: "image/png",
            };
            // Captionless ("")
            const reply1 = yield (0, seraphinaImageAnalysis_1.seraphinaAnalyzeImage)("user_img_1", fakeAttachment, "", "cheerful");
            assert_1.default.strictEqual(reply1, "Nice Toram screenshot!");
            assert_1.default.strictEqual(findOneCount, 0, "Image analysis does not need to read ChatMemory");
            // Whitespace caption ("   ")
            yield (0, seraphinaImageAnalysis_1.seraphinaAnalyzeImage)("user_img_1", fakeAttachment, "   ", "cheerful");
            // Non-empty caption
            yield (0, seraphinaImageAnalysis_1.seraphinaAnalyzeImage)("user_img_1", fakeAttachment, "Rate my build", "cheerful");
            const saved = store.docs.get("user_img_1");
            assert_1.default.strictEqual(saved.length, 6);
            assert_1.default.strictEqual(saved[0].role, "user");
            assert_1.default.strictEqual(saved[0].content, "[Shared an image]");
            assert_1.default.strictEqual(saved[1].role, "model");
            assert_1.default.strictEqual(saved[2].content, "[Shared an image]");
            assert_1.default.strictEqual(saved[4].content, "Rate my build");
            assert_1.default.ok(saved.every((m) => m.content.trim().length > 0 && typeof m.timeStamp === "number"), "No empty user messages allowed in ChatMemory");
            assert_1.default.strictEqual(store.calls[0].update.$push.messages.$slice, -10);
            console.log("✓ Writer 3 passed: seraphinaAnalyzeImage stores '[Shared an image]' for captionless images and never empty turns.");
        }
        // Scenario 9: Conversation reply sanitizes legacy history and appends [user, model] atomically after success
        {
            const legacyCorrupted = [
                { role: "model", content: "Leading orphan" },
                { role: "user", content: "Hi", timeStamp: 100 },
                { role: "model", content: "Hello!", timeStamp: 200 },
                { role: "model", content: "Corrupted Toram dump", timeStamp: 300 },
            ];
            const store = createInMemoryStore({ user_convo_1: legacyCorrupted });
            const existingDoc = { userID: "user_convo_1", messages: [...legacyCorrupted] };
            const existingSnapshot = JSON.stringify(existingDoc.messages);
            let capturedHistory = [];
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            seraphinaPrompt_1.genAI.chats.create = (opts) => {
                capturedHistory = opts.history;
                return {
                    sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "I remember you!" }); }),
                };
            };
            const reply = yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_convo_1", "Do you remember me?", "", "", existingDoc);
            assert_1.default.strictEqual(reply, "I remember you!");
            assert_1.default.deepStrictEqual(capturedHistory.map((c) => { var _a, _b; return [c.role, (_b = (_a = c.parts) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.text]; }), [
                ["user", "Hi"],
                ["model", "Hello!"],
            ], "Legacy corrupted history must be sanitized before passing to Gemini");
            assert_1.default.strictEqual(JSON.stringify(existingDoc.messages), existingSnapshot, "existingMemory.messages must not be mutated in place");
            const lastCall = store.calls[store.calls.length - 1];
            assert_1.default.strictEqual(lastCall.update.$push.messages.$slice, -10);
            const pushed = lastCall.update.$push.messages.$each;
            assert_1.default.strictEqual(pushed[0].role, "user");
            assert_1.default.strictEqual(pushed[0].content, "Do you remember me?");
            assert_1.default.strictEqual(pushed[1].role, "model");
            assert_1.default.strictEqual(pushed[1].content, "I remember you!");
            assert_1.default.ok(pushed[1].timeStamp >= pushed[0].timeStamp, "Chronological timestamps preserved");
            console.log("✓ Writer 4 passed: generateSeraphinaConvoReply sanitizes legacy history and appends atomically.");
        }
        // Scenario 10: Empty replies & failed model calls do NOT write incomplete exchanges
        {
            const store = createInMemoryStore();
            chatMemorySchema_1.default.findOne = () => __awaiter(void 0, void 0, void 0, function* () { return null; });
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            // Convo empty reply
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "   " }); }),
            });
            const emptyConvo = yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_fail", "hello", "", "");
            assert_1.default.ok(emptyConvo.includes("out of sync"));
            // Convo thrown error
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () {
                    throw new Error("Simulated Gemini failure");
                }),
            });
            const errConvo = yield (0, generateSeraphinaConvoReply_1.generateSeraphinaConvoReply)("serene", "user_fail", "hello", "", "");
            assert_1.default.ok(errConvo.includes("out of sync"));
            // Command query empty reply
            seraphinaPrompt_1.genAI.chats.create = () => ({
                sendMessage: () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "" }); }),
            });
            const dummyCmd = {
                name: "/lvl",
                aliases: ["lvl"],
                category: "leveling",
                usage: "/lvl",
                description: "Shows level",
                examples: ["/lvl"],
                notes: "",
            };
            yield (0, generateCommandQueryReply_1.generateCommandQueryReply)("how to check lvl", dummyCmd, "serene", "user_fail");
            // Image analysis empty reply
            axios_1.default.get = () => __awaiter(void 0, void 0, void 0, function* () { return ({ data: Buffer.from("img") }); });
            seraphinaPrompt_1.genAI.models.generateContent = () => __awaiter(void 0, void 0, void 0, function* () { return ({ text: "" }); });
            yield (0, seraphinaImageAnalysis_1.seraphinaAnalyzeImage)("user_fail", { url: "https://example.com/a.png", contentType: "image/png" }, "look", "serene");
            assert_1.default.strictEqual(store.calls.length, 0, "Failed or empty replies must never write to ChatMemory");
            console.log("✓ Writer 5 passed: Empty replies and failed model calls write zero ChatMemory updates.");
        }
        // ============================================================
        // 3. Concurrency & Duplicate-Key Retry Tests
        // ============================================================
        // Scenario 11: Concurrent updates do not overwrite one another, stay <= 10, preserve alternation
        {
            const store = createInMemoryStore();
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            const turns = Array.from({ length: 7 }, (_, idx) => (0, chatMemoryUtils_1.appendChatMemoryTurn)("user_concurrent_1", `message ${idx + 1}`, `reply ${idx + 1}`, 1000 + idx * 100, 1050 + idx * 100, chatMemoryUtils_1.CHAT_MEMORY_MAX_HISTORY));
            yield Promise.all(turns);
            const saved = store.docs.get("user_concurrent_1");
            assert_1.default.strictEqual(saved.length, 10, "7 concurrent exchanges (14 msgs) must slice cleanly to 10");
            assert_1.default.strictEqual(store.calls.length, 7, "All 7 atomic updates must execute");
            for (let i = 0; i < saved.length; i += 2) {
                assert_1.default.strictEqual(saved[i].role, "user", `Index ${i} must be user`);
                assert_1.default.strictEqual(saved[i + 1].role, "model", `Index ${i + 1} must be model`);
                const turnNum = saved[i].content.replace("message ", "");
                assert_1.default.strictEqual(saved[i + 1].content, `reply ${turnNum}`, "Each user message must stay paired with its own model reply");
                assert_1.default.ok(saved[i + 1].timeStamp >= saved[i].timeStamp);
            }
            console.log("✓ Concurrency 1 passed: Concurrent updates preserve pairs, alternation, and 10-message cap.");
        }
        // Scenario 12: Simultaneous first-time upserts with simulated E11000 duplicate-key retry
        {
            const store = createInMemoryStore({}, { simulateDuplicateKeyOnSecondUpsert: true });
            chatMemorySchema_1.default.findOneAndUpdate = store.findOneAndUpdate;
            yield Promise.all([
                (0, chatMemoryUtils_1.appendChatMemoryTurn)("user_race_1", "first hi", "first reply", 1000, 1010),
                (0, chatMemoryUtils_1.appendChatMemoryTurn)("user_race_1", "second hi", "second reply", 1020, 1030),
            ]);
            const saved = store.docs.get("user_race_1");
            assert_1.default.strictEqual(store.calls.length, 3, "Second upsert hitting E11000 must trigger exactly one non-upsert retry");
            assert_1.default.strictEqual(store.calls[2].options.upsert, undefined, "Retry must not pass upsert: true");
            assert_1.default.strictEqual(saved.length, 4, "Both concurrent first-time exchanges must be persisted");
            assert_1.default.deepStrictEqual(saved.map((m) => [m.role, m.content]), [
                ["user", "first hi"],
                ["model", "first reply"],
                ["user", "second hi"],
                ["model", "second reply"],
            ]);
            console.log("✓ Concurrency 2 passed: Simultaneous first-time upserts recover cleanly from E11000 via single retry.");
        }
        // Scenario 13: Unrelated DB errors are NOT swallowed by appendChatMemoryTurn
        {
            chatMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                const dbErr = new Error("MongoNetworkError: connection closed");
                dbErr.code = 89;
                throw dbErr;
            });
            yield assert_1.default.rejects(() => (0, chatMemoryUtils_1.appendChatMemoryTurn)("user_db_err", "hello", "world", 1000, 1010), /MongoNetworkError/, "Unrelated DB errors must propagate and not be silently swallowed");
            console.log("✓ Concurrency 3 passed: Unrelated database errors propagate properly.");
        }
    }
    finally {
        chatMemorySchema_1.default.findOne = origFindOne;
        chatMemorySchema_1.default.findOneAndUpdate = origFindOneAndUpdate;
        chatMemorySchema_1.default.prototype.save = origSave;
        seraphinaPrompt_1.genAI.chats.create = origChatsCreate;
        seraphinaPrompt_1.genAI.models.generateContent = origGenerateContent;
        axios_1.default.get = origAxiosGet;
        fs_1.default.readFileSync = origReadFileSync;
    }
    console.log("\nAll 13 ChatMemory Integrity & Concurrency Test Scenarios Passed Successfully!");
});
runTests().catch((err) => {
    console.error("ChatMemory tests failed:", err);
    process.exit(1);
});
