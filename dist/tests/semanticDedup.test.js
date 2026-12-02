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
const semanticMemoryDeduplication_1 = require("../cognition/utils/semanticMemoryDeduplication");
const generateEmbedding_1 = require("../cognition/vector/generateEmbedding");
const qdrant_1 = require("../cognition/vector/qdrant");
const retrieveMemories_1 = require("../cognition/vector/retrieveMemories");
const runCognition_1 = require("../cognition/vector/runCognition");
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const generateSeraphinaRankUpMessage_1 = require("../utils/LLMUtils/generateSeraphinaRankUpMessage");
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const NOW = 1760000000000;
const HOUR_MS = 60 * 60 * 1000;
const makeIncoming = (overrides = {}) => (Object.assign({ memoryVersion: 1, source: "direct_statement", category: "preference", statement: "I prefer bow builds.", confidence: 0.85, stability: 0.75, significance: 0.55, topics: ["toram", "builds"], relatedEntities: ["bow"], emotionalIntensity: 0.15, recallStrength: 0.5 }, overrides));
const makeStored = (overrides = {}) => (Object.assign(Object.assign(Object.assign({ _id: "doc_1" }, makeIncoming()), { user_id: "user_a", createdAt: NOW - 24 * HOUR_MS, updatedAt: NOW - 24 * HOUR_MS, times_recalled: 0, vector_embed_id: "vec_1", reinforcementCount: 1, lastReinforcedAt: NOW - 24 * HOUR_MS, isActive: true, processedInteractionIds: ["int_init"] }), overrides));
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting MEM-005 Semantic Deduplication & Reinforcement Tests...\n");
    // ============================================================
    // 1. Normalization & Deduplication Tests
    // ============================================================
    {
        // Exact, capitalization, whitespace, and punctuation differences
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("  The User Lives in Delhi!!  "), (0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("the   user lives in delhi."));
        // Meaningful negations and numbers are preserved
        assert_1.default.notStrictEqual((0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("The user likes bow builds."), (0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("The user does not like bow builds."));
        assert_1.default.notStrictEqual((0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("The user is 24 years old."), (0, semanticMemoryDeduplication_1.normalizeSemanticStatement)("The user is 25 years old."));
        const existingBow = makeStored({
            _id: "doc_bow",
            vector_embed_id: "vec_bow",
            statement: "I prefer bow builds.",
            category: "preference",
            relatedEntities: ["bow"],
        });
        // Exact normalized match
        const exactMatch = (0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({ statement: "  i   PREFER bow builds!! " }), [existingBow], new Map(), "user_a");
        assert_1.default.ok(exactMatch, "Exact normalized duplicate must match");
        assert_1.default.strictEqual(exactMatch.matchType, "exact_normalized");
        assert_1.default.strictEqual(exactMatch.candidate._id, "doc_bow");
        // Safe paraphrase match above threshold
        const paraphraseMatch = (0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({
            statement: "I like using bow builds.",
            relatedEntities: ["bow"],
        }), [existingBow], new Map([["vec_bow", semanticMemoryDeduplication_1.SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD + 0.03]]), "user_a");
        assert_1.default.ok(paraphraseMatch, "Safe paraphrase above threshold must match");
        assert_1.default.strictEqual(paraphraseMatch.matchType, "semantic_similarity");
        assert_1.default.strictEqual(paraphraseMatch.candidate._id, "doc_bow");
        // Similar but unrelated facts must NOT merge
        const katanaIncoming = makeIncoming({
            statement: "I prefer katana builds.",
            relatedEntities: ["katana"],
        });
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(katanaIncoming, [existingBow], new Map([["vec_bow", 0.92]]), "user_a"), null, "Different weapon builds with disjoint entities must not merge");
        const existingPizza = makeStored({
            _id: "doc_pizza",
            vector_embed_id: "vec_pizza",
            statement: "The user likes pizza.",
            relatedEntities: [],
        });
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({ statement: "The user likes ramen.", relatedEntities: [] }), [existingPizza], new Map([["vec_pizza", 0.91]]), "user_a"), null, "Similar-structure unrelated facts must not merge");
        // Negation / polarity difference must NOT merge as duplicate
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({ statement: "I no longer prefer bow builds." }), [existingBow], new Map([["vec_bow", 0.94]]), "user_a"), null, "Opposite polarity statements must not merge as duplicates");
        // Category mismatch must NOT merge
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({
            category: "project",
            statement: "I prefer bow builds.",
        }), [existingBow], new Map([["vec_bow", 0.98]]), "user_a"), null, "Incompatible categories must not merge");
        // Cross-user isolation in duplicate finder
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(makeIncoming({ statement: "I prefer bow builds." }), [existingBow], new Map([["vec_bow", 0.99]]), "user_b"), null, "User B must never match User A's semantic memory");
        console.log("✓ Normalization and deduplication tests passed.");
    }
    // ============================================================
    // 2. Reinforcement & Source Promotion Tests
    // ============================================================
    {
        const base = makeStored({
            source: "direct_statement",
            confidence: 0.72,
            stability: 0.68,
            significance: 0.5,
            reinforcementCount: 1,
            processedInteractionIds: ["int_1"],
            vector_embed_id: "vec_keep_me",
            topics: ["toram", "Builds"],
            relatedEntities: ["Bow"],
        });
        const incoming = makeIncoming({
            source: "direct_statement",
            confidence: 0.8,
            stability: 0.75,
            significance: 0.6,
            topics: ["builds", "archery", "sniper"],
            relatedEntities: ["bow", "Crossfire"],
        });
        // 1st genuine confirmation (count 1 -> 2): stays direct_statement
        const r1 = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(base, incoming, NOW, "int_2");
        assert_1.default.strictEqual(r1.skipped, false);
        assert_1.default.ok(r1.update);
        assert_1.default.strictEqual(r1.update.source, "direct_statement");
        assert_1.default.strictEqual(r1.update.reinforcementCount, 2);
        assert_1.default.ok(r1.update.confidence > base.confidence);
        assert_1.default.ok(r1.update.confidence <= 1);
        assert_1.default.ok(r1.update.stability > base.stability && r1.update.stability <= 1);
        assert_1.default.ok(r1.update.significance > base.significance &&
            r1.update.significance <= 1);
        assert_1.default.strictEqual(r1.update.vector_embed_id, "vec_keep_me");
        assert_1.default.deepStrictEqual(r1.update.topics, [
            "toram",
            "Builds",
            "archery",
            "sniper",
        ]);
        assert_1.default.deepStrictEqual(r1.update.relatedEntities, ["Bow", "Crossfire"]);
        // 2nd genuine confirmation (count 2 -> 3): promotes to repeated_pattern with diminishing returns
        const afterR1 = Object.assign(Object.assign(Object.assign({}, base), r1.update), { processedInteractionIds: ["int_1", "int_2"] });
        const r2 = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(afterR1, incoming, NOW + HOUR_MS, "int_3");
        assert_1.default.strictEqual(r2.skipped, false);
        assert_1.default.strictEqual(r2.update.source, "repeated_pattern");
        assert_1.default.strictEqual(r2.update.reinforcementCount, 3);
        const delta1 = r1.update.confidence - base.confidence;
        const delta2 = r2.update.confidence - afterR1.confidence;
        assert_1.default.ok(delta2 > 0 && delta2 < delta1, `Expected diminishing returns: delta2 (${delta2}) < delta1 (${delta1})`);
        // Inference + inference MUST stay inference and strictly < 0.7 (<= 0.65)
        let infDoc = makeStored({
            source: "inference",
            confidence: 0.55,
            stability: 0.5,
            significance: 0.4,
            reinforcementCount: 1,
            processedInteractionIds: ["inf_0"],
        });
        const infIncoming = makeIncoming({
            source: "inference",
            confidence: 0.95,
        });
        for (let i = 1; i <= 6; i++) {
            const infStep = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(infDoc, infIncoming, NOW + i * HOUR_MS, `inf_${i}`);
            assert_1.default.strictEqual(infStep.skipped, false);
            assert_1.default.strictEqual(infStep.update.source, "inference", "Inference repetition must never promote source");
            assert_1.default.ok(infStep.update.confidence <= semanticMemoryDeduplication_1.INFERENCE_MAX_CONFIDENCE &&
                infStep.update.confidence < 0.7, `Inference confidence (${infStep.update.confidence}) must stay < 0.7`);
            infDoc = Object.assign(Object.assign(Object.assign({}, infDoc), infStep.update), { processedInteractionIds: [
                    ...(infDoc.processedInteractionIds || []),
                    `inf_${i}`,
                ] });
        }
        // Inference + genuine direct confirmation upgrades to direct_statement
        const promotedFromInf = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(infDoc, makeIncoming({
            source: "direct_statement",
            statement: "The user explicitly prefers bow builds.",
            confidence: 0.88,
        }), NOW + 10 * HOUR_MS, "direct_confirm_1");
        assert_1.default.strictEqual(promotedFromInf.skipped, false);
        assert_1.default.strictEqual(promotedFromInf.update.source, "direct_statement");
        assert_1.default.ok(promotedFromInf.update.confidence >= 0.88);
        assert_1.default.strictEqual(promotedFromInf.update.statement, "The user explicitly prefers bow builds.");
        // Unknown source is handled conservatively and never promoted
        const unknownDoc = makeStored({
            source: "rumor",
            confidence: 0.4,
            stability: 0.4,
            significance: 0.4,
            processedInteractionIds: ["u_1"],
        });
        const unknownStep = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(unknownDoc, makeIncoming({ source: "direct_statement", confidence: 0.9 }), NOW, "u_2");
        assert_1.default.strictEqual(unknownStep.skipped, false);
        assert_1.default.strictEqual(unknownStep.update.source, "rumor");
        assert_1.default.strictEqual(unknownStep.update.confidence, 0.4);
        // Bounded topic & entity array lengths
        const manyItems = Array.from({ length: 30 }, (_, idx) => `item_${idx}`);
        const boundedStep = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(base, makeIncoming({ topics: manyItems, relatedEntities: manyItems }), NOW, "int_bounds");
        assert_1.default.ok(boundedStep.update.topics.length <= semanticMemoryDeduplication_1.MAX_SEMANTIC_TOPICS);
        assert_1.default.ok(boundedStep.update.relatedEntities.length <= semanticMemoryDeduplication_1.MAX_SEMANTIC_ENTITIES);
        console.log("✓ Reinforcement, bounds, and source promotion tests passed.");
    }
    // ============================================================
    // 3. Idempotency Tests
    // ============================================================
    {
        const doc = makeStored({
            source: "direct_statement",
            confidence: 0.75,
            reinforcementCount: 2,
            processedInteractionIds: ["int_1", "int_2"],
            lastReinforcedAt: NOW - 1000,
            updatedAt: NOW - 1000,
        });
        // Same interaction ID processed again -> skipped even hours later
        const dupIdPlan = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(doc, makeIncoming(), NOW + 12 * HOUR_MS, "int_2");
        assert_1.default.strictEqual(dupIdPlan.skipped, true);
        assert_1.default.strictEqual(dupIdPlan.reason, "duplicate_interaction_id");
        assert_1.default.strictEqual(dupIdPlan.update, null);
        // Different genuine interaction ID -> allowed even 1 second later
        const newIdPlan = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(doc, makeIncoming(), NOW, "int_3");
        assert_1.default.strictEqual(newIdPlan.skipped, false);
        assert_1.default.strictEqual(newIdPlan.update.reinforcementCount, 3);
        assert_1.default.strictEqual(newIdPlan.update.source, "repeated_pattern");
        // Missing interaction ID within fallback cooldown -> skipped conservatively
        const missingWithinWindow = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(doc, makeIncoming(), NOW, undefined);
        assert_1.default.strictEqual(missingWithinWindow.skipped, true);
        assert_1.default.strictEqual(missingWithinWindow.reason, "missing_interaction_id_within_cooldown");
        // Missing interaction ID outside cooldown -> never promotes to repeated_pattern
        const missingAfterWindow = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(doc, makeIncoming(), NOW + semanticMemoryDeduplication_1.MISSING_INTERACTION_ID_COOLDOWN_MS + 1000, undefined);
        assert_1.default.strictEqual(missingAfterWindow.skipped, false);
        assert_1.default.strictEqual(missingAfterWindow.update.source, "direct_statement", "Missing interaction ID must never trigger repeated_pattern promotion");
        console.log("✓ Pure idempotency tests passed.");
    }
    // ============================================================
    // 4. Contradiction Detection Tests
    // ============================================================
    {
        const livesDelhi = makeStored({
            _id: "doc_delhi",
            vector_embed_id: "vec_delhi",
            category: "identity",
            statement: "The user lives in Delhi.",
            source: "direct_statement",
            confidence: 0.9,
            relatedEntities: ["Delhi"],
        });
        // Delhi -> Mumbai (compatible identity/life_event categories)
        const movedMumbai = makeIncoming({
            category: "life_event",
            statement: "The user moved to Mumbai.",
            source: "direct_statement",
            confidence: 0.9,
            relatedEntities: ["Mumbai"],
        });
        const delhiContradicted = (0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(movedMumbai, [livesDelhi], new Map([["vec_delhi", 0.78]]), "user_a");
        assert_1.default.strictEqual(delhiContradicted.length, 1);
        assert_1.default.strictEqual(delhiContradicted[0]._id, "doc_delhi");
        // Explicit preference reversal
        const prefersBow = makeStored({
            _id: "doc_pref_bow",
            vector_embed_id: "vec_pref_bow",
            category: "preference",
            statement: "I prefer bow builds.",
            relatedEntities: ["bow"],
        });
        const noLongerBow = makeIncoming({
            category: "preference",
            statement: "I no longer prefer bow builds.",
            source: "direct_statement",
            confidence: 0.85,
            relatedEntities: ["bow"],
        });
        const bowReversal = (0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(noLongerBow, [prefersBow], new Map([["vec_pref_bow", 0.88]]), "user_a");
        assert_1.default.strictEqual(bowReversal.length, 1);
        assert_1.default.strictEqual(bowReversal[0]._id, "doc_pref_bow");
        // Explicit weapon switch
        const mainsHalberd = makeStored({
            _id: "doc_halberd",
            vector_embed_id: "vec_halberd",
            category: "preference",
            statement: "The user mains halberd.",
            relatedEntities: ["halberd"],
        });
        const switchedKatana = makeIncoming({
            category: "preference",
            statement: "The user switched main weapon to katana.",
            source: "direct_statement",
            confidence: 0.88,
            relatedEntities: ["katana"],
        });
        const weaponSwitch = (0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(switchedKatana, [mainsHalberd], new Map([["vec_halberd", 0.74]]), "user_a");
        assert_1.default.strictEqual(weaponSwitch.length, 1);
        assert_1.default.strictEqual(weaponSwitch[0]._id, "doc_halberd");
        // Ambiguous / tentative statement must leave existing active
        const thinkingMumbai = makeIncoming({
            category: "life_event",
            statement: "The user is thinking about moving to Mumbai.",
            source: "direct_statement",
            confidence: 0.85,
        });
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(thinkingMumbai, [livesDelhi], new Map([["vec_delhi", 0.82]]), "user_a").length, 0, "Ambiguous tentative statement must not supersede");
        // Inference must NEVER supersede a confirmed direct statement
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(Object.assign(Object.assign({}, movedMumbai), { source: "inference", confidence: 0.9 }), [livesDelhi], new Map([["vec_delhi", 0.9]]), "user_a").length, 0, "Inference must never supersede established fact");
        // Low-confidence claim (< 0.7) must NEVER supersede established fact
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(Object.assign(Object.assign({}, movedMumbai), { source: "direct_statement", confidence: 0.65 }), [livesDelhi], new Map([["vec_delhi", 0.9]]), "user_a").length, 0, "Low-confidence claim must never supersede established fact");
        // Unrelated memories in the same category must remain active
        const likesCoffee = makeStored({
            _id: "doc_coffee",
            vector_embed_id: "vec_coffee",
            category: "preference",
            statement: "The user likes coffee.",
            relatedEntities: ["coffee"],
        });
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(makeIncoming({
            category: "preference",
            statement: "The user likes tea.",
            confidence: 0.9,
            relatedEntities: ["tea"],
        }), [likesCoffee], new Map([["vec_coffee", 0.85]]), "user_a").length, 0, "Unrelated same-category memories must remain active");
        // Cross-user isolation in contradiction finder
        assert_1.default.strictEqual((0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(movedMumbai, [livesDelhi], new Map([["vec_delhi", 0.92]]), "user_b").length, 0, "User B must never supersede User A's memory");
        console.log("✓ Contradiction detection and safeguard tests passed.");
    }
    // ============================================================
    // 5. End-to-End Persistence, User Isolation, & Mongo/Qdrant Consistency
    // ============================================================
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origQdrantSearch = qdrant_1.qdrant.search;
    const origQdrantUpsert = qdrant_1.qdrant.upsert;
    const origQdrantDelete = qdrant_1.qdrant.delete;
    const origSemFindOne = semanticMemorySchema_1.default.findOne;
    const origSemFind = semanticMemorySchema_1.default.find;
    const origSemCreate = semanticMemorySchema_1.default.create;
    const origSemFindOneAndUpdate = semanticMemorySchema_1.default.findOneAndUpdate;
    const origEpiFind = episodicMemorySchema_1.default.find;
    const origRelFindOne = relationshipStateSchema_1.default.findOne;
    const origRefFind = reflectiveMemorySchema_1.default.find;
    try {
        seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
            return ({
                embeddings: [{ values: new Array(768).fill(0.2) }],
            });
        });
        // 5A. Retry idempotency & reinforcement without creating duplicate vectors
        {
            const store = [];
            const qdrantPoints = new Map();
            let upsertCalls = 0;
            const capturedSearchFilters = [];
            const capturedUpdateFilters = [];
            qdrant_1.qdrant.search = (_col, opts) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c, _d;
                capturedSearchFilters.push(opts.filter);
                const targetUser = (_d = (_c = (_b = (_a = opts.filter) === null || _a === void 0 ? void 0 : _a.must) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.match) === null || _d === void 0 ? void 0 : _d.value;
                return store
                    .filter((d) => d.user_id === targetUser && d.isActive !== false)
                    .map((d) => ({
                    id: d.vector_embed_id,
                    score: 0.95,
                    payload: { userID: d.user_id, type: "semantic" },
                }));
            });
            qdrant_1.qdrant.upsert = (_col, body) => __awaiter(void 0, void 0, void 0, function* () {
                upsertCalls++;
                for (const pt of body.points) {
                    qdrantPoints.set(pt.id, pt.payload);
                }
            });
            qdrant_1.qdrant.delete = (_col, body) => __awaiter(void 0, void 0, void 0, function* () {
                for (const id of body.points) {
                    qdrantPoints.delete(id);
                }
            });
            semanticMemorySchema_1.default.findOne = (filter) => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    return store.find((d) => d.user_id === filter.user_id &&
                        d.isActive !== false &&
                        Array.isArray(d.processedInteractionIds) &&
                        d.processedInteractionIds.includes(filter.processedInteractionIds)) || null;
                }),
            });
            semanticMemorySchema_1.default.find = (filter) => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    return store.filter((d) => d.user_id === filter.user_id && d.isActive !== false);
                }),
            });
            semanticMemorySchema_1.default.create = (doc) => __awaiter(void 0, void 0, void 0, function* () {
                const created = Object.assign({ _id: `doc_${store.length + 1}` }, doc);
                store.push(created);
                return created;
            });
            semanticMemorySchema_1.default.findOneAndUpdate = (filter, update) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c;
                capturedUpdateFilters.push(filter);
                const target = store.find((d) => {
                    var _a;
                    return d._id === filter._id &&
                        d.user_id === filter.user_id &&
                        d.isActive !== false &&
                        (!((_a = filter.processedInteractionIds) === null || _a === void 0 ? void 0 : _a.$ne) ||
                            !(d.processedInteractionIds || []).includes(filter.processedInteractionIds.$ne));
                });
                if (!target)
                    return null;
                if (update.$set)
                    Object.assign(target, update.$set);
                if ((_a = update.$inc) === null || _a === void 0 ? void 0 : _a.reinforcementCount) {
                    target.reinforcementCount =
                        (target.reinforcementCount || 0) + update.$inc.reinforcementCount;
                }
                if ((_c = (_b = update.$push) === null || _b === void 0 ? void 0 : _b.processedInteractionIds) === null || _c === void 0 ? void 0 : _c.$each) {
                    target.processedInteractionIds = [
                        ...(target.processedInteractionIds || []),
                        ...update.$push.processedInteractionIds.$each,
                    ];
                }
                return target;
            });
            const fact = makeIncoming({
                statement: "I prefer bow builds.",
                topics: ["toram"],
                relatedEntities: ["bow"],
            });
            // Initial creation
            const res1 = yield (0, runCognition_1.persistValidatedSemanticMemory)(fact, "user_a", "job_1", NOW);
            assert_1.default.strictEqual(res1.action, "created");
            assert_1.default.strictEqual(store.length, 1);
            assert_1.default.strictEqual(qdrantPoints.size, 1);
            assert_1.default.strictEqual(upsertCalls, 1);
            // Exact retry with same job_1 -> skipped, no duplicate doc or vector
            const retry1 = yield (0, runCognition_1.persistValidatedSemanticMemory)(fact, "user_a", "job_1", NOW + 1000);
            assert_1.default.strictEqual(retry1.action, "skipped");
            assert_1.default.strictEqual(retry1.reason, "duplicate_interaction_id");
            assert_1.default.strictEqual(store.length, 1);
            assert_1.default.strictEqual(store[0].reinforcementCount, 1);
            assert_1.default.strictEqual(qdrantPoints.size, 1);
            assert_1.default.strictEqual(upsertCalls, 1);
            // Distinct interaction job_2 -> reinforces without creating a second vector
            const res2 = yield (0, runCognition_1.persistValidatedSemanticMemory)(fact, "user_a", "job_2", NOW + HOUR_MS);
            assert_1.default.strictEqual(res2.action, "reinforced");
            assert_1.default.strictEqual(store.length, 1);
            assert_1.default.strictEqual(store[0].reinforcementCount, 2);
            assert_1.default.strictEqual(res2.vectorId, res1.vectorId);
            assert_1.default.strictEqual(qdrantPoints.size, 1);
            assert_1.default.strictEqual(upsertCalls, 1, "Ordinary reinforcement with unchanged metadata must not create or rewrite vector");
            // Atomic update filter included user_id and interaction idempotency guard
            assert_1.default.strictEqual(capturedUpdateFilters[0].user_id, "user_a");
            assert_1.default.deepStrictEqual(capturedUpdateFilters[0].processedInteractionIds, { $ne: "job_2" });
            // Retry of job_2 -> skipped, count stays 2
            const retry2 = yield (0, runCognition_1.persistValidatedSemanticMemory)(fact, "user_a", "job_2", NOW + 2 * HOUR_MS);
            assert_1.default.strictEqual(retry2.action, "skipped");
            assert_1.default.strictEqual(store[0].reinforcementCount, 2);
            // User B saves the same fact -> creates separate record, never reinforces User A
            const userBRes = yield (0, runCognition_1.persistValidatedSemanticMemory)(fact, "user_b", "job_b1", NOW + 2 * HOUR_MS);
            assert_1.default.strictEqual(userBRes.action, "created");
            assert_1.default.strictEqual(store.length, 2);
            assert_1.default.strictEqual(store[0].user_id, "user_a");
            assert_1.default.strictEqual(store[0].reinforcementCount, 2);
            assert_1.default.strictEqual(store[1].user_id, "user_b");
            assert_1.default.strictEqual(store[1].reinforcementCount, 1);
            assert_1.default.ok(capturedSearchFilters.every((f) => { var _a, _b; return ((_b = (_a = f === null || f === void 0 ? void 0 : f.must) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.key) === "userID" && Boolean(f.must[0].match.value); }), "Every Qdrant search must enforce userID filter");
            console.log("✓ End-to-end idempotency, reinforcement, and user isolation tests passed.");
        }
        // 5B. Superseding deletes old Qdrant vector AFTER MongoDB soft-superseding, and retrieval excludes it
        {
            const store = [
                makeStored({
                    _id: "doc_delhi_1",
                    user_id: "user_a",
                    category: "identity",
                    statement: "The user lives in Delhi.",
                    vector_embed_id: "vec_delhi_1",
                    processedInteractionIds: ["job_delhi"],
                    isActive: true,
                }),
            ];
            const deletedVectors = [];
            const orderLog = [];
            qdrant_1.qdrant.search = (_col, opts) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c, _d;
                const targetUser = (_d = (_c = (_b = (_a = opts.filter) === null || _a === void 0 ? void 0 : _a.must) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.match) === null || _d === void 0 ? void 0 : _d.value;
                return store
                    .filter((d) => d.user_id === targetUser)
                    .map((d) => ({
                    id: d.vector_embed_id,
                    score: 0.82,
                    payload: { userID: d.user_id, type: "semantic" },
                }));
            });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () {
                orderLog.push("qdrant_upsert");
            });
            qdrant_1.qdrant.delete = (_col, body) => __awaiter(void 0, void 0, void 0, function* () {
                orderLog.push("qdrant_delete");
                deletedVectors.push(...body.points);
            });
            semanticMemorySchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
            semanticMemorySchema_1.default.find = (filter) => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    return store.filter((d) => {
                        var _a, _b;
                        if (d.user_id !== filter.user_id)
                            return false;
                        if (((_a = filter.isActive) === null || _a === void 0 ? void 0 : _a.$ne) === false && d.isActive === false) {
                            return false;
                        }
                        if ((_b = filter.vector_embed_id) === null || _b === void 0 ? void 0 : _b.$in) {
                            return filter.vector_embed_id.$in.includes(d.vector_embed_id);
                        }
                        return true;
                    });
                }),
            });
            semanticMemorySchema_1.default.create = (doc) => __awaiter(void 0, void 0, void 0, function* () {
                orderLog.push("mongo_create");
                const created = Object.assign({ _id: "doc_mumbai_2" }, doc);
                store.push(created);
                return created;
            });
            semanticMemorySchema_1.default.findOneAndUpdate = (filter, update) => __awaiter(void 0, void 0, void 0, function* () {
                orderLog.push("mongo_supersede");
                const target = store.find((d) => d._id === filter._id &&
                    d.user_id === filter.user_id &&
                    d.isActive !== false);
                if (!target)
                    return null;
                Object.assign(target, update.$set);
                return target;
            });
            const res = yield (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming({
                category: "life_event",
                statement: "The user moved to Mumbai.",
                source: "direct_statement",
                confidence: 0.9,
                relatedEntities: ["Mumbai"],
            }), "user_a", "job_mumbai", NOW);
            assert_1.default.strictEqual(res.action, "created");
            assert_1.default.deepStrictEqual(res.supersededIds, ["doc_delhi_1"]);
            assert_1.default.deepStrictEqual(deletedVectors, ["vec_delhi_1"]);
            assert_1.default.strictEqual(store[0].isActive, false);
            assert_1.default.strictEqual(store[0].supersededBy, "doc_mumbai_2");
            assert_1.default.deepStrictEqual(orderLog, [
                "qdrant_upsert",
                "mongo_create",
                "mongo_supersede",
                "qdrant_delete",
            ]);
            // Verify retrieval excludes superseded Delhi memory and returns Mumbai
            episodicMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
            relationshipStateSchema_1.default.findOne = () => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }),
            });
            reflectiveMemorySchema_1.default.find = () => ({
                sort: () => ({ limit: () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) }) }),
            });
            const retrieved = yield (0, retrieveMemories_1.retriveRelatedMemories)("Where does the user live?", "user_a");
            assert_1.default.ok(retrieved.includes("The user moved to Mumbai."));
            assert_1.default.ok(!retrieved.includes("The user lives in Delhi."), "Superseded memory must be excluded from retrieval");
            console.log("✓ Superseding order, Qdrant cleanup, and retrieval exclusion tests passed.");
        }
        // 5C. Qdrant insert failure prevents MongoDB creation; MongoDB failure rolls back & surfaces rollback error
        {
            let mongoCreateCalled = false;
            let rollbackCalled = false;
            let supersedeCalled = false;
            qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () { return []; });
            semanticMemorySchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
            semanticMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return []; }) });
            semanticMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
                mongoCreateCalled = true;
                return {};
            });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Qdrant unavailable");
            });
            yield assert_1.default.rejects(() => (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming(), "user_a", "job_qfail", NOW), /Qdrant unavailable/);
            assert_1.default.strictEqual(mongoCreateCalled, false, "Qdrant insert failure must prevent MongoDB document creation");
            // MongoDB failure attempts Qdrant rollback (success case)
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () { });
            qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                rollbackCalled = true;
            });
            semanticMemorySchema_1.default.findOneAndUpdate = () => __awaiter(void 0, void 0, void 0, function* () {
                supersedeCalled = true;
                return null;
            });
            semanticMemorySchema_1.default.create = () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Mongo write error");
            });
            yield assert_1.default.rejects(() => (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming(), "user_a", "job_mfail_1", NOW), /Mongo write error/);
            assert_1.default.strictEqual(rollbackCalled, true, "MongoDB failure must attempt Qdrant rollback");
            assert_1.default.strictEqual(supersedeCalled, false, "Failed new memory persistence must not deactivate existing memories");
            // MongoDB failure + Qdrant rollback failure is explicitly surfaced
            qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Qdrant delete timeout");
            });
            let surfacedErr = null;
            try {
                yield (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming(), "user_a", "job_mfail_2", NOW);
            }
            catch (err) {
                surfacedErr = err;
            }
            assert_1.default.ok(surfacedErr, "Rollback failure must throw/surface an error");
            assert_1.default.strictEqual(surfacedErr.rollbackFailed, true, "Rollback failure must be explicitly marked on surfaced error");
            console.log("✓ MongoDB / Qdrant failure and rollback surfacing tests passed.");
        }
        // 5D. Offline Gemini model migration verification (zero live API calls)
        {
            assert_1.default.strictEqual(seraphinaPrompt_1.aiModel, "gemini-3.5-flash-lite", "Shared Gemini generation model constant must be gemini-3.5-flash-lite");
            const origGenerateContent = seraphinaPrompt_1.genAI.models.generateContent;
            try {
                let capturedRankUpModel = "";
                seraphinaPrompt_1.genAI.models.generateContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                    capturedRankUpModel = req.model;
                    return { text: "Mock rank up message" };
                });
                yield (0, generateSeraphinaRankUpMessage_1.generateSeraphinaRankUpMessage)("serene", "Sky Knight", "user_a");
                assert_1.default.strictEqual(capturedRankUpModel, "gemini-3.5-flash-lite", "Rank-up generator must use gemini-3.5-flash-lite");
                let capturedEmbedModel = "";
                let capturedEmbedDim = 0;
                seraphinaPrompt_1.genAI.models.embedContent = (req) => __awaiter(void 0, void 0, void 0, function* () {
                    var _a;
                    capturedEmbedModel = req.model;
                    capturedEmbedDim = (_a = req.config) === null || _a === void 0 ? void 0 : _a.outputDimensionality;
                    return { embeddings: [{ values: new Array(768).fill(0.1) }] };
                });
                const vec = yield (0, generateEmbedding_1.generateEmbedding)("test embedding");
                assert_1.default.strictEqual(capturedEmbedModel, "gemini-embedding-001");
                assert_1.default.strictEqual(capturedEmbedDim, 768);
                assert_1.default.strictEqual(vec.length, 768);
            }
            finally {
                seraphinaPrompt_1.genAI.models.generateContent = origGenerateContent;
            }
            console.log("✓ Offline Gemini model migration & embedding preservation tests passed.");
        }
        // 5E. Concurrent reinforcement retry, stale observation protection, and zero extra embedding calls
        {
            const sharedDoc = makeStored({
                _id: "doc_concurrent",
                user_id: "user_a",
                source: "direct_statement",
                statement: "I prefer bow builds.",
                confidence: 0.72,
                stability: 0.7,
                significance: 0.5,
                topics: ["toram"],
                relatedEntities: ["bow"],
                reinforcementCount: 1,
                updatedAt: NOW - HOUR_MS,
                lastReinforcedAt: NOW - HOUR_MS,
                vector_embed_id: "vec_concurrent",
                processedInteractionIds: ["msg:100"],
            });
            // Stale observation older than existing.updatedAt is rejected
            const stalePlan = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(sharedDoc, makeIncoming({ statement: "I prefer bow builds." }), NOW - 2 * HOUR_MS, "msg:099");
            assert_1.default.strictEqual(stalePlan.skipped, true);
            assert_1.default.strictEqual(stalePlan.reason, "stale_observation_older_than_existing");
            let embedCalls = 0;
            const upsertedVectorIds = [];
            let findCalls = 0;
            let updateCalls = 0;
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                embedCalls++;
                return { embeddings: [{ values: new Array(768).fill(0.3) }] };
            });
            qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () {
                return [
                    {
                        id: "vec_concurrent",
                        score: 0.96,
                        payload: { userID: "user_a", type: "semantic" },
                    },
                ];
            });
            qdrant_1.qdrant.upsert = (_col, body) => __awaiter(void 0, void 0, void 0, function* () {
                for (const pt of body.points)
                    upsertedVectorIds.push(pt.id);
            });
            semanticMemorySchema_1.default.findOne = (filter) => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    if (filter.processedInteractionIds) {
                        return (sharedDoc.processedInteractionIds || []).includes(filter.processedInteractionIds)
                            ? Object.assign({}, sharedDoc) : null;
                    }
                    if (filter._id === sharedDoc._id && filter.user_id === sharedDoc.user_id) {
                        return Object.assign({}, sharedDoc);
                    }
                    return null;
                }),
            });
            semanticMemorySchema_1.default.find = () => ({
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    findCalls++;
                    // Return snapshot of sharedDoc at read time (both concurrent callers see stale updatedAt)
                    return [Object.assign(Object.assign({}, sharedDoc), { topics: [...sharedDoc.topics], processedInteractionIds: [...(sharedDoc.processedInteractionIds || [])] })];
                }),
            });
            semanticMemorySchema_1.default.findOneAndUpdate = (filter, update) => __awaiter(void 0, void 0, void 0, function* () {
                var _a, _b, _c, _d;
                updateCalls++;
                if (filter._id !== sharedDoc._id ||
                    filter.user_id !== sharedDoc.user_id ||
                    sharedDoc.isActive === false ||
                    (filter.updatedAt !== undefined &&
                        filter.updatedAt !== sharedDoc.updatedAt) ||
                    (((_a = filter.processedInteractionIds) === null || _a === void 0 ? void 0 : _a.$ne) &&
                        (sharedDoc.processedInteractionIds || []).includes(filter.processedInteractionIds.$ne))) {
                    return null;
                }
                if (update.$set)
                    Object.assign(sharedDoc, update.$set);
                if ((_b = update.$inc) === null || _b === void 0 ? void 0 : _b.reinforcementCount) {
                    sharedDoc.reinforcementCount =
                        (sharedDoc.reinforcementCount || 0) + update.$inc.reinforcementCount;
                }
                if ((_d = (_c = update.$push) === null || _c === void 0 ? void 0 : _c.processedInteractionIds) === null || _d === void 0 ? void 0 : _d.$each) {
                    sharedDoc.processedInteractionIds = [
                        ...(sharedDoc.processedInteractionIds || []),
                        ...update.$push.processedInteractionIds.$each,
                    ];
                }
                return Object.assign({}, sharedDoc);
            });
            // Two distinct interactions arrive concurrently with the same timestamp and new topics
            const [resA, resB] = yield Promise.all([
                (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming({
                    statement: "I prefer bow builds.",
                    topics: ["toram", "archery"],
                    relatedEntities: ["bow"],
                }), "user_a", "msg:101", NOW),
                (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming({
                    statement: "I prefer bow builds.",
                    topics: ["toram", "sniper"],
                    relatedEntities: ["bow"],
                }), "user_a", "msg:102", NOW),
            ]);
            assert_1.default.strictEqual(resA.action, "reinforced");
            assert_1.default.strictEqual(resB.action, "reinforced");
            assert_1.default.strictEqual(findCalls, 2);
            assert_1.default.ok(updateCalls >= 3, "Expected optimistic-concurrency conflict + retry");
            assert_1.default.strictEqual(sharedDoc.reinforcementCount, 3, "Both concurrent confirmations must be counted");
            assert_1.default.strictEqual(sharedDoc.source, "repeated_pattern", "3rd distinct confirmation must promote to repeated_pattern even under concurrency");
            assert_1.default.ok(sharedDoc.topics.includes("archery"));
            assert_1.default.ok(sharedDoc.topics.includes("sniper"));
            assert_1.default.strictEqual(embedCalls, 2, "Must use exactly 1 embedding call per interaction (zero extra embedding calls on vector refresh)");
            assert_1.default.ok(upsertedVectorIds.every((id) => id === "vec_concurrent"), "Vector refreshes during reinforcement must reuse the existing vector_embed_id");
            console.log("✓ Concurrent reinforcement retry, stale guard, and zero extra embedding call tests passed.");
        }
        // 5F. Qdrant deletion failure during superseding is surfaced cleanly without crashing
        {
            const oldDoc = makeStored({
                _id: "doc_delhi_cleanup",
                user_id: "user_a",
                category: "identity",
                statement: "The user lives in Delhi.",
                vector_embed_id: "vec_delhi_stale",
                processedInteractionIds: ["msg:200"],
            });
            seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    embeddings: [{ values: new Array(768).fill(0.4) }],
                });
            });
            qdrant_1.qdrant.search = () => __awaiter(void 0, void 0, void 0, function* () {
                return [
                    {
                        id: "vec_delhi_stale",
                        score: 0.84,
                        payload: { userID: "user_a", type: "semantic" },
                    },
                ];
            });
            qdrant_1.qdrant.upsert = () => __awaiter(void 0, void 0, void 0, function* () { });
            qdrant_1.qdrant.delete = () => __awaiter(void 0, void 0, void 0, function* () {
                throw new Error("Simulated Qdrant delete failure");
            });
            semanticMemorySchema_1.default.findOne = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return null; }) });
            semanticMemorySchema_1.default.find = () => ({ lean: () => __awaiter(void 0, void 0, void 0, function* () { return [oldDoc]; }) });
            semanticMemorySchema_1.default.create = (doc) => __awaiter(void 0, void 0, void 0, function* () {
                return (Object.assign({ _id: "doc_mumbai_new" }, doc));
            });
            semanticMemorySchema_1.default.findOneAndUpdate = (_filter, update) => __awaiter(void 0, void 0, void 0, function* () {
                Object.assign(oldDoc, update.$set);
                return oldDoc;
            });
            const res = yield (0, runCognition_1.persistValidatedSemanticMemory)(makeIncoming({
                category: "life_event",
                statement: "The user moved to Mumbai.",
                source: "direct_statement",
                confidence: 0.9,
                relatedEntities: ["Mumbai"],
            }), "user_a", "msg:201", NOW);
            assert_1.default.strictEqual(res.action, "created");
            assert_1.default.strictEqual(oldDoc.isActive, false);
            assert_1.default.strictEqual(oldDoc.supersededBy, "doc_mumbai_new");
            assert_1.default.deepStrictEqual(res.supersededIds, ["doc_delhi_cleanup"]);
            assert_1.default.deepStrictEqual(res.vectorCleanupFailures, ["vec_delhi_stale"]);
            console.log("✓ Superseding Qdrant vector cleanup failure surfacing test passed.");
        }
    }
    finally {
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        qdrant_1.qdrant.search = origQdrantSearch;
        qdrant_1.qdrant.upsert = origQdrantUpsert;
        qdrant_1.qdrant.delete = origQdrantDelete;
        semanticMemorySchema_1.default.findOne = origSemFindOne;
        semanticMemorySchema_1.default.find = origSemFind;
        semanticMemorySchema_1.default.create = origSemCreate;
        semanticMemorySchema_1.default.findOneAndUpdate = origSemFindOneAndUpdate;
        episodicMemorySchema_1.default.find = origEpiFind;
        relationshipStateSchema_1.default.findOne = origRelFindOne;
        reflectiveMemorySchema_1.default.find = origRefFind;
    }
    console.log("\nAll MEM-005 Semantic Deduplication & Reinforcement Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("MEM-005 tests failed:", err);
    process.exit(1);
});
