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
const zod_mjs_1 = require("openai/helpers/zod.mjs");
const openai_1 = require("../cognition/utils/openai");
const memoryExtractors_1 = require("../cognition/vector/memoryExtractors");
const qdrant_1 = require("../cognition/vector/qdrant");
const runCognition_1 = require("../cognition/vector/runCognition");
const inferEpisodicMemory_1 = require("../cognition/zodValidation/inferEpisodicMemory");
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const makeValidEpisodic = (overrides = {}) => (Object.assign({ memoryVersion: 1, memorySource: "direct_interaction", summary: "Celebrated clearing a guild raid event after weeks of effort.", sceneDescription: "Late-evening celebration in the guild hall chat.", perspective: "First-person", emotionalTone: "warm and relieved", emotions: {
        curiosity: 0.2,
        warmth: 0.85,
        sadness: null,
        concern: null,
        attachment: 0.6,
        admiration: 0.7,
        existentialWeight: 0,
    }, emotionalIntensity: 0.65, internalResponse: "Felt proud seeing their persistence pay off.", interpretedMeaning: "Shared triumph strengthened camaraderie.", relationshipImpact: {
        trustShift: 0.08,
        attachmentShift: 0.06,
        familiarityShift: 0.07,
    }, topics: ["guild raid", "teamwork"], peopleInvolved: ["Tester", "Seraphina"], significance: 0.75, recallStrength: 0.8, associatedMemories: [], narrativeTags: ["milestone", "bonding"], uncertainty: 0.15, retrievalMetadata: {
        semanticWeight: 0.5,
        emotionalWeight: 0.8,
        narrativeWeight: 0.75,
        relationshipWeight: 0.65,
    } }, overrides));
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting Episodic Memory Schema Compatibility & Pipeline Tests...\n");
    // ============================================================
    // 1. OpenAI SDK zodTextFormat() compatibility verification
    // ============================================================
    {
        const format = (0, zod_mjs_1.zodTextFormat)(inferEpisodicMemory_1.episodicMemorySchema, "episodic_memory");
        assert_1.default.strictEqual(format.type, "json_schema");
        assert_1.default.strictEqual(format.name, "episodic_memory");
        assert_1.default.strictEqual(format.strict, true);
        const emotionsSchema = format.schema.properties.emotions;
        const emotionKeys = [
            "curiosity",
            "warmth",
            "sadness",
            "concern",
            "attachment",
            "admiration",
            "existentialWeight",
        ];
        assert_1.default.deepStrictEqual([...emotionsSchema.required].sort(), [...emotionKeys].sort(), "All 7 emotion keys must be required in OpenAI strict JSON schema");
        for (const key of emotionKeys) {
            const prop = emotionsSchema.properties[key];
            const hasNull = Array.isArray(prop.anyOf) && prop.anyOf.some((v) => v.type === "null");
            assert_1.default.strictEqual(hasNull, true, `Emotion field ${key} must be nullable in generated JSON schema`);
        }
        // Verify unrelated required fields remain strictly non-nullable
        const rootProps = format.schema.properties;
        assert_1.default.strictEqual(rootProps.summary.type, "string");
        assert_1.default.strictEqual(rootProps.emotionalIntensity.type, "number");
        console.log("✓ Test 1 passed: zodTextFormat() accepts episodicMemorySchema with strict schema intact.");
    }
    // ============================================================
    // 2. Valid outputs with null, zero, numeric, and omitted emotion fields
    // ============================================================
    {
        const withNullsAndZero = makeValidEpisodic();
        const parsed1 = inferEpisodicMemory_1.episodicMemorySchema.safeParse(withNullsAndZero);
        assert_1.default.strictEqual(parsed1.success, true, "Valid episodic output with null and 0 emotions must parse");
        if (parsed1.success) {
            assert_1.default.strictEqual(parsed1.data.emotions.sadness, null, "Explicit null must be preserved");
            assert_1.default.strictEqual(parsed1.data.emotions.existentialWeight, 0, "Meaningful 0 must stay 0");
            assert_1.default.strictEqual(parsed1.data.emotions.warmth, 0.85, "Numeric emotion must stay intact");
        }
        // Omitted emotion keys (legacy/partial object compatibility)
        const withOmitted = makeValidEpisodic({
            emotions: { warmth: 0.7 },
        });
        const parsed2 = inferEpisodicMemory_1.episodicMemorySchema.safeParse(withOmitted);
        assert_1.default.strictEqual(parsed2.success, true, "Omitted optional emotion keys must still parse");
        if (parsed2.success) {
            assert_1.default.strictEqual(parsed2.data.emotions.curiosity, undefined, "Omitted key must remain undefined");
            assert_1.default.strictEqual(parsed2.data.emotions.warmth, 0.7);
        }
        console.log("✓ Test 2 passed: Valid episodic outputs preserve null, 0, numeric, and omitted values.");
    }
    // ============================================================
    // 3. Invalid types, out-of-range bounds, and null on non-nullable fields rejected
    // ============================================================
    {
        // Out-of-range emotions
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { curiosity: 1.2 } })).success, false, "Emotion > 1 must be rejected");
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { sadness: -0.05 } })).success, false, "Emotion < 0 must be rejected");
        // Invalid emotion type
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { warmth: "high" } })).success, false, "Non-numeric emotion must be rejected");
        // Unrelated required fields must NOT accept null
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ summary: null })).success, false, "Required summary must reject null");
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ emotionalIntensity: null })).success, false, "Required emotionalIntensity must reject null");
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({ memorySource: "unknown_source" })).success, false, "Invalid memorySource enum must be rejected");
        assert_1.default.strictEqual(inferEpisodicMemory_1.episodicMemorySchema.safeParse(makeValidEpisodic({
            relationshipImpact: { trustShift: 2, attachmentShift: 0, familiarityShift: 0 },
        })).success, false, "Out-of-range relationshipImpact must be rejected");
        console.log("✓ Test 3 passed: Invalid types, bounds, and null on required fields remain rejected.");
    }
    // ============================================================
    // 4. Extractor + runCognition offline episodic path verification
    // ============================================================
    const origOpenAiParse = openai_1.openai.responses.parse;
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origQdrantUpsert = qdrant_1.qdrant.upsert;
    const origEpiCreate = episodicMemorySchema_1.default.create;
    try {
        const callSequence = [];
        const qdrantUpserts = [];
        const mongoCreated = [];
        const validPayload = makeValidEpisodic();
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
                        reason: "Emotionally meaningful shared milestone",
                        memoryTypes: {
                            episodic: true,
                            semantic: false,
                            relationship: false,
                            reflectionCandidate: false,
                        },
                        emotionalSignificance: 0.7,
                        narrativeSignificance: 0.7,
                        relationshipSignificance: 0.3,
                    },
                };
            }
            if (schemaName === "episodic_memory") {
                // Simulate SDK strict parser validating JSON string through $parseRaw
                const parsed = req.text.format.$parseRaw(JSON.stringify(validPayload));
                return {
                    status: "completed",
                    incomplete_details: null,
                    output_parsed: parsed,
                };
            }
            return { status: "completed", output_parsed: null };
        });
        seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
            return ({
                embeddings: [{ values: new Array(768).fill(0.15) }],
            });
        });
        qdrant_1.qdrant.upsert = (collection, opts) => __awaiter(void 0, void 0, void 0, function* () {
            qdrantUpserts.push({ collection, points: opts.points });
            return { status: "ok" };
        });
        episodicMemorySchema_1.default.create = (doc) => __awaiter(void 0, void 0, void 0, function* () {
            mongoCreated.push(doc);
            return Object.assign({ _id: "epi_test_doc_1" }, doc);
        });
        // Direct extractor check
        const direct = yield (0, memoryExtractors_1.extractEpisodicMemory)("test interaction");
        assert_1.default.ok(direct, "extractEpisodicMemory must succeed and return parsed memory");
        assert_1.default.strictEqual(direct === null || direct === void 0 ? void 0 : direct.emotions.sadness, null);
        assert_1.default.strictEqual(direct === null || direct === void 0 ? void 0 : direct.emotions.warmth, 0.85);
        // Full runCognition episodic branch check
        callSequence.length = 0;
        yield (0, runCognition_1.runCognition)("## Current Speaker (Target User)\nTester\n\n## Current User Message\nTester: We finally cleared the raid tonight!\n\n## Seraphina's Actual Reply\nSeraphina: That was amazing!", "user_epi_offline_1", "interaction_epi_1");
        assert_1.default.deepStrictEqual(callSequence, ["memory_evaluation", "episodic_memory"], "runCognition must run evaluation then episodic extraction separately");
        assert_1.default.strictEqual(qdrantUpserts.length, 1);
        assert_1.default.strictEqual(qdrantUpserts[0].collection, "episodic_memories");
        assert_1.default.deepStrictEqual(qdrantUpserts[0].points[0].payload, {
            userID: "user_epi_offline_1",
            type: "episodic",
        });
        assert_1.default.strictEqual(mongoCreated.length, 1);
        assert_1.default.strictEqual(mongoCreated[0].user_id, "user_epi_offline_1");
        assert_1.default.strictEqual(mongoCreated[0].vector_embed_id, qdrantUpserts[0].points[0].id, "MongoDB vector_embed_id must match Qdrant point ID");
        console.log("✓ Test 4 passed: extractEpisodicMemory and runCognition episodic persistence path verified offline.");
    }
    finally {
        openai_1.openai.responses.parse = origOpenAiParse;
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        qdrant_1.qdrant.upsert = origQdrantUpsert;
        episodicMemorySchema_1.default.create = origEpiCreate;
    }
    console.log("\nAll Episodic Memory Schema Compatibility & Pipeline Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("Episodic schema tests failed:", err);
    process.exit(1);
});
