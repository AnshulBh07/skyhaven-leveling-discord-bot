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
const qdrant_1 = require("../cognition/vector/qdrant");
const retrieveMemories_1 = require("../cognition/vector/retrieveMemories");
const episodicMemorySchema_1 = __importDefault(require("../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../models/cognition/semanticMemorySchema"));
const seraphinaPrompt_1 = require("../utils/LLMUtils/seraphinaPrompt");
const NOW = 1750000000000;
const DAY_MS = 24 * 60 * 60 * 1000;
const makeSemantic = (overrides = {}) => (Object.assign({ memoryVersion: 1, source: "direct_statement", category: "preference", statement: "User mains halberd in Toram Online.", confidence: 0.85, stability: 0.8, significance: 0.5, topics: ["toram"], relatedEntities: ["halberd"], emotionalIntensity: 0.15, recallStrength: 0.5, user_id: "user_1", createdAt: NOW - 5 * DAY_MS, updatedAt: NOW - 5 * DAY_MS, times_recalled: 0, vector_embed_id: "sem_1" }, overrides));
const makeEpisodic = (overrides = {}) => (Object.assign({ memoryVersion: 1, memorySource: "direct_interaction", summary: "Celebrated clearing a tough guild raid together", sceneDescription: "Evening raid chat", perspective: "First-person", emotionalTone: "excited", emotions: { warmth: 0.7 }, emotionalIntensity: 0.6, internalResponse: "Felt proud of the team", interpretedMeaning: "Shared camaraderie", relationshipImpact: {
        trustShift: 0.05,
        attachmentShift: 0.04,
        familiarityShift: 0.05,
    }, topics: ["raid"], peopleInvolved: ["Alice"], significance: 0.6, recallStrength: 0.5, associatedMemories: [], narrativeTags: ["raid"], uncertainty: 0.2, retrievalMetadata: {
        semanticWeight: 0.5,
        emotionalWeight: 0.6,
        narrativeWeight: 0.5,
        relationshipWeight: 0.5,
    }, user_id: "user_1", createdAt: NOW - 3 * DAY_MS, updatedAt: NOW - 3 * DAY_MS, times_recalled: 0, vector_embed_id: "epi_1" }, overrides));
const makeReflection = (overrides = {}) => (Object.assign({ triggerEvent: "Late night discussion", reflection: "User opens up when conversations stay calm.", selfObservation: "I respond best when I keep things grounded.", behavioralAdjustment: "Keep tone steady and patient.", emotionalEffect: "warmth", confidence: 0.85, relatedMemories: [], personalityImpact: { warmth: 0.05 }, user_id: "user_1", createdAt: NOW - 2 * DAY_MS, updatedAt: NOW - 2 * DAY_MS }, overrides));
const runTests = () => __awaiter(void 0, void 0, void 0, function* () {
    console.log("Starting MEM-004 Confidence-Aware Retrieval Tests...\n");
    // ============================================================
    // 1. Semantic Scoring Tests
    // ============================================================
    {
        const base = makeSemantic({
            confidence: 0.7,
            stability: 0.7,
            significance: 0.5,
            source: "direct_statement",
        });
        // Higher vector relevance improves ranking
        assert_1.default.ok((0, retrieveMemories_1.getSemanticScore)(base, 0.85) > (0, retrieveMemories_1.getSemanticScore)(base, 0.55), "Higher vector similarity must yield higher semantic score");
        // Higher confidence improves ranking
        assert_1.default.ok((0, retrieveMemories_1.getSemanticScore)(makeSemantic({ confidence: 0.95 }), 0.7) >
            (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ confidence: 0.45 }), 0.7), "Higher confidence must improve semantic score");
        // Higher stability improves ranking
        assert_1.default.ok((0, retrieveMemories_1.getSemanticScore)(makeSemantic({ stability: 0.95 }), 0.7) >
            (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ stability: 0.35 }), 0.7), "Higher stability must improve semantic score");
        // Source preference follows MEM-003: repeated_pattern > direct_statement > inference
        const sRepeated = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ source: "repeated_pattern" }), 0.7);
        const sDirect = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ source: "direct_statement" }), 0.7);
        const sInference = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ source: "inference" }), 0.7);
        const sUnknown = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ source: "unknown_src" }), 0.7);
        assert_1.default.ok(sRepeated > sDirect && sDirect > sInference, "Source hierarchy must follow repeated_pattern > direct_statement > inference");
        assert_1.default.strictEqual(sUnknown, sInference, "Unknown source must safely receive no extra source bonus");
        // Source preference remains subtle relative to vector relevance
        const relevantInference = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            source: "inference",
            confidence: 0.7,
            stability: 0.7,
            significance: 0.5,
        }), 0.85);
        const lessRelevantRepeated = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            source: "repeated_pattern",
            confidence: 0.7,
            stability: 0.7,
            significance: 0.5,
        }), 0.6);
        assert_1.default.ok(relevantInference > lessRelevantRepeated, "Subtle source bonus must not let a much less relevant memory outrank a substantially more relevant one");
        // Relevant direct fact beats weakly relevant emotional inference (audit scenario)
        const directFact = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            source: "direct_statement",
            confidence: 0.95,
            stability: 0.85,
            significance: 0.4,
            emotionalIntensity: 0.1,
        }), 0.8);
        const emotionalInference = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            source: "inference",
            confidence: 0.55,
            stability: 0.5,
            significance: 0.85,
            emotionalIntensity: 0.95,
        }), 0.25);
        assert_1.default.ok(directFact > emotionalInference, "Relevant high-confidence direct fact must outrank weakly relevant emotional inference");
        // Emotional intensity does NOT influence semantic scoring
        assert_1.default.strictEqual((0, retrieveMemories_1.getSemanticScore)(makeSemantic({ emotionalIntensity: 0.0 }), 0.7), (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ emotionalIntensity: 1.0 }), 0.7), "Emotional intensity must have zero impact on semantic scoring");
        // Invalid, missing, and non-finite inputs stay finite and within [0, 1]
        const badSemantic = makeSemantic({
            confidence: NaN,
            stability: Infinity,
            significance: -2,
            source: undefined,
        });
        const safeBadScore = (0, retrieveMemories_1.getSemanticScore)(badSemantic, NaN);
        assert_1.default.ok(Number.isFinite(safeBadScore) && safeBadScore === 0);
        const overOneScore = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            confidence: 5,
            stability: 2,
            significance: 3,
            source: "repeated_pattern",
        }), 2.5);
        assert_1.default.ok(Number.isFinite(overOneScore) && overOneScore >= 0 && overOneScore <= 1, "Clamped semantic score must never exceed 1");
        // Missing confidence/stability must not artificially boost a memory
        const missingFieldsScore = (0, retrieveMemories_1.getSemanticScore)(makeSemantic({
            confidence: undefined,
            stability: undefined,
        }), 0.7);
        assert_1.default.ok(missingFieldsScore < (0, retrieveMemories_1.getSemanticScore)(makeSemantic({ confidence: 0.5, stability: 0.5 }), 0.7), "Missing confidence/stability must use conservative defaults");
        console.log("✓ Semantic scoring tests passed.");
    }
    // ============================================================
    // 2. Episodic Scoring Tests
    // ============================================================
    {
        const baseEpi = makeEpisodic();
        // Vector relevance improves ranking
        assert_1.default.ok((0, retrieveMemories_1.getEpisodicScore)(baseEpi, 0.85, NOW) > (0, retrieveMemories_1.getEpisodicScore)(baseEpi, 0.45, NOW), "Higher vector similarity must improve episodic score");
        // Significance, emotional intensity, and recall strength contribute
        assert_1.default.ok((0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ significance: 0.9 }), 0.7, NOW) >
            (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ significance: 0.2 }), 0.7, NOW));
        assert_1.default.ok((0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ emotionalIntensity: 0.9 }), 0.7, NOW) >
            (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ emotionalIntensity: 0.1 }), 0.7, NOW));
        assert_1.default.ok((0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ recallStrength: 0.9 }), 0.7, NOW) >
            (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ recallStrength: 0.1 }), 0.7, NOW));
        // Higher uncertainty reduces the score
        assert_1.default.ok((0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ uncertainty: 0.1 }), 0.7, NOW) >
            (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ uncertainty: 0.9 }), 0.7, NOW), "Higher uncertainty must reduce episodic score");
        // Recent episodes receive mild preference over older ones
        const recentScore = (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ createdAt: NOW - 1 * DAY_MS }), 0.7, NOW);
        const oldScore = (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ createdAt: NOW - 180 * DAY_MS }), 0.7, NOW);
        assert_1.default.ok(recentScore > oldScore && recentScore - oldScore < 0.08, "Recent episodes should get a mild, bounded preference");
        // Old relevant episodes remain retrievable and outrank less relevant brand-new episodes
        const oldRelevant = (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ createdAt: NOW - 365 * DAY_MS }), 0.85, NOW);
        const newWeak = (0, retrieveMemories_1.getEpisodicScore)(makeEpisodic({ createdAt: NOW - 1000 }), 0.55, NOW);
        assert_1.default.ok(oldRelevant > newWeak, "Relevant 1-year-old episode must still outrank less relevant recent episode");
        // Invalid/missing dates & numeric fields handled safely and deterministically
        const badEpi = makeEpisodic({
            significance: NaN,
            emotionalIntensity: Infinity,
            recallStrength: -1,
            uncertainty: undefined,
            createdAt: NaN,
        });
        const safeEpiScore = (0, retrieveMemories_1.getEpisodicScore)(badEpi, 0.5, NOW);
        assert_1.default.ok(Number.isFinite(safeEpiScore) && safeEpiScore >= 0 && safeEpiScore <= 1, "Invalid episodic fields must produce a safe normalized score");
        assert_1.default.strictEqual((0, retrieveMemories_1.getEpisodicScore)(baseEpi, 0.7, NOW), (0, retrieveMemories_1.getEpisodicScore)(baseEpi, 0.7, NOW), "Episodic score must be deterministic for fixed memory and evaluation time");
        console.log("✓ Episodic scoring tests passed.");
    }
    // ============================================================
    // 3. Formatting & Reflection Confidence Tests
    // ============================================================
    {
        // High-confidence direct & repeated semantic memories remain clean
        assert_1.default.strictEqual((0, retrieveMemories_1.formatSemanticMemoryEntry)(makeSemantic({
            source: "direct_statement",
            confidence: 0.9,
            statement: "User mains halberd.",
        })), "User mains halberd.");
        assert_1.default.strictEqual((0, retrieveMemories_1.formatSemanticMemoryEntry)(makeSemantic({
            source: "repeated_pattern",
            confidence: 0.8,
            statement: "User plays late at night.",
        })), "User plays late at night.");
        // High-confidence inference is visibly qualified as Inferred
        assert_1.default.strictEqual((0, retrieveMemories_1.formatSemanticMemoryEntry)(makeSemantic({
            source: "inference",
            confidence: 0.8,
            statement: "User enjoys lore discussions.",
        })), "[Inferred] User enjoys lore discussions.");
        // Low-confidence inference is visibly qualified as Inferred + Tentative
        assert_1.default.strictEqual((0, retrieveMemories_1.formatSemanticMemoryEntry)(makeSemantic({
            source: "inference",
            confidence: 0.5,
            statement: "User might prefer solo bosses.",
        })), "[Inferred, Tentative] User might prefer solo bosses.");
        // Low-confidence direct statement is visibly qualified as Tentative
        assert_1.default.strictEqual((0, retrieveMemories_1.formatSemanticMemoryEntry)(makeSemantic({
            source: "direct_statement",
            confidence: 0.55,
            statement: "User may switch to bow.",
        })), "[Tentative] User may switch to bow.");
        // Reflections: confidence influences selection, low-confidence is qualified, capped at 3
        const reflections = [
            makeReflection({
                selfObservation: "Very uncertain newest guess.",
                confidence: 0.2,
                updatedAt: NOW - 1000,
            }),
            makeReflection({
                selfObservation: "High confidence reflection 1.",
                confidence: 0.9,
                updatedAt: NOW - 1 * DAY_MS,
            }),
            makeReflection({
                selfObservation: "High confidence reflection 2.",
                confidence: 0.85,
                updatedAt: NOW - 2 * DAY_MS,
            }),
            makeReflection({
                selfObservation: "High confidence reflection 3.",
                confidence: 0.8,
                updatedAt: NOW - 3 * DAY_MS,
            }),
        ];
        const formattedReflections = (0, retrieveMemories_1.selectAndFormatReflections)(reflections, NOW);
        const bulletLines = formattedReflections
            .split("\n")
            .map((l) => l.trim())
            .filter((l) => l.startsWith("- "));
        assert_1.default.strictEqual(bulletLines.length, 3, "Reflection output must stay capped at 3");
        assert_1.default.ok(!formattedReflections.includes("Very uncertain newest guess."), "Three strong recent reflections should rank above a 0.2-confidence reflection");
        // When only low-confidence reflections exist, they are NOT hard-discarded, but visibly qualified
        const onlyLowConf = (0, retrieveMemories_1.selectAndFormatReflections)([
            makeReflection({
                selfObservation: "User might appreciate quieter replies.",
                confidence: 0.4,
                updatedAt: NOW - 1000,
            }),
        ], NOW);
        assert_1.default.ok(onlyLowConf.includes("- [Tentative] User might appreciate quieter replies."), "Low-confidence reflection must be preserved and qualified as [Tentative]");
        console.log("✓ Semantic & reflective formatting tests passed.");
    }
    // ============================================================
    // 4. Top-5 Cap & Deterministic Tie-Breaking Tests
    // ============================================================
    {
        const sevenSemantics = Array.from({ length: 7 }, (_, i) => makeSemantic({
            vector_embed_id: `sem_${i + 1}`,
            statement: `Fact ${i + 1}`,
            createdAt: NOW - (i + 1) * 1000,
        }));
        const semScores = new Map(sevenSemantics.map((m) => [m.vector_embed_id, 0.7]));
        const top5A = (0, retrieveMemories_1.getRelevantSemanticMemories)(sevenSemantics, semScores);
        const top5B = (0, retrieveMemories_1.getRelevantSemanticMemories)([...sevenSemantics].reverse(), semScores);
        assert_1.default.strictEqual(top5A.length, 5, "Semantic retrieval must stay capped at 5");
        assert_1.default.deepStrictEqual(top5A.map((m) => m.vector_embed_id), top5B.map((m) => m.vector_embed_id), "Equal-score semantic tie-breaking must be deterministic regardless of input order");
        const sevenEpisodics = Array.from({ length: 7 }, (_, i) => makeEpisodic({
            vector_embed_id: `epi_${i + 1}`,
            summary: `Episode ${i + 1}`,
            createdAt: NOW - 5 * DAY_MS,
        }));
        const epiScores = new Map(sevenEpisodics.map((m) => [m.vector_embed_id, 0.7]));
        const top5EpiA = (0, retrieveMemories_1.getRelevantEpisodicMemories)(sevenEpisodics, epiScores, NOW);
        const top5EpiB = (0, retrieveMemories_1.getRelevantEpisodicMemories)([...sevenEpisodics].reverse(), epiScores, NOW);
        assert_1.default.strictEqual(top5EpiA.length, 5, "Episodic retrieval must stay capped at 5");
        assert_1.default.deepStrictEqual(top5EpiA.map((m) => m.vector_embed_id), top5EpiB.map((m) => m.vector_embed_id), "Equal-score episodic tie-breaking must be deterministic regardless of input order");
        console.log("✓ Top-5 caps and deterministic tie-breaking tests passed.");
    }
    // ============================================================
    // 5. MongoDB Hydration User Isolation & End-to-End Compatibility
    // ============================================================
    const origEmbedContent = seraphinaPrompt_1.genAI.models.embedContent;
    const origQdrantSearch = qdrant_1.qdrant.search;
    const origEpiFind = episodicMemorySchema_1.default.find;
    const origSemFind = semanticMemorySchema_1.default.find;
    const origRelFindOne = relationshipStateSchema_1.default.findOne;
    const origRefFind = reflectiveMemorySchema_1.default.find;
    try {
        const targetUserId = "user_isolation_42";
        let capturedEpiFilter = null;
        let capturedSemFilter = null;
        const capturedQdrantFilters = [];
        seraphinaPrompt_1.genAI.models.embedContent = () => __awaiter(void 0, void 0, void 0, function* () {
            return ({
                embeddings: [{ values: new Array(768).fill(0.1) }],
            });
        });
        qdrant_1.qdrant.search = (collection, opts) => __awaiter(void 0, void 0, void 0, function* () {
            capturedQdrantFilters.push({ collection, filter: opts.filter });
            if (collection === "episodic_memories") {
                return [
                    {
                        id: "vec_epi_1",
                        score: 0.82,
                        payload: { userID: targetUserId, type: "episodic" },
                    },
                ];
            }
            return [
                {
                    id: "vec_sem_1",
                    score: 0.88,
                    payload: { userID: targetUserId, type: "semantic" },
                },
                {
                    id: "vec_sem_2",
                    score: 0.76,
                    payload: { userID: targetUserId, type: "semantic" },
                },
            ];
        });
        episodicMemorySchema_1.default.find = (filter) => {
            capturedEpiFilter = filter;
            return {
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    return [
                        makeEpisodic({
                            user_id: targetUserId,
                            vector_embed_id: "vec_epi_1",
                            summary: "Cleared guild raid together",
                            emotionalTone: "joyful",
                        }),
                    ];
                }),
            };
        };
        semanticMemorySchema_1.default.find = (filter) => {
            capturedSemFilter = filter;
            return {
                lean: () => __awaiter(void 0, void 0, void 0, function* () {
                    return [
                        makeSemantic({
                            user_id: targetUserId,
                            vector_embed_id: "vec_sem_1",
                            source: "direct_statement",
                            confidence: 0.92,
                            statement: "User mains halberd.",
                        }),
                        makeSemantic({
                            user_id: targetUserId,
                            vector_embed_id: "vec_sem_2",
                            source: "inference",
                            confidence: 0.55,
                            statement: "User might enjoy solo farming.",
                        }),
                    ];
                }),
            };
        };
        relationshipStateSchema_1.default.findOne = () => ({
            lean: () => __awaiter(void 0, void 0, void 0, function* () {
                return ({
                    overallImpression: "Warm guildmate",
                    perceivedTraits: ["friendly"],
                    communicationPatterns: ["casual"],
                    recurringDynamics: ["banter"],
                    insideJokes: [],
                });
            }),
        });
        reflectiveMemorySchema_1.default.find = () => ({
            sort: () => ({
                limit: () => ({
                    lean: () => __awaiter(void 0, void 0, void 0, function* () {
                        return [
                            makeReflection({
                                user_id: targetUserId,
                                confidence: 0.45,
                                selfObservation: "User may like shorter replies.",
                            }),
                        ];
                    }),
                }),
            }),
        });
        const context = yield (0, retrieveMemories_1.retriveRelatedMemories)("what weapon do I use?", targetUserId);
        assert_1.default.deepStrictEqual(capturedEpiFilter, { user_id: targetUserId, vector_embed_id: { $in: ["vec_epi_1"] } }, "Episodic MongoDB hydration must include user_id predicate");
        assert_1.default.deepStrictEqual(capturedSemFilter, {
            user_id: targetUserId,
            isActive: { $ne: false },
            vector_embed_id: { $in: ["vec_sem_1", "vec_sem_2"] },
        }, "Semantic MongoDB hydration must include user_id and active predicate");
        assert_1.default.strictEqual(capturedQdrantFilters.length, 2);
        for (const qf of capturedQdrantFilters) {
            assert_1.default.deepStrictEqual(qf.filter, {
                must: [{ key: "userID", match: { value: targetUserId } }],
            });
        }
        assert_1.default.ok(context.includes("## Relevant Experiences"));
        assert_1.default.ok(context.includes("Cleared guild raid together (joyful)"));
        assert_1.default.ok(context.includes("## Known Truths"));
        assert_1.default.ok(context.includes("User mains halberd."));
        assert_1.default.ok(context.includes("[Inferred, Tentative] User might enjoy solo farming."));
        assert_1.default.ok(context.includes("## Relationship Context"));
        assert_1.default.ok(context.includes("## Personal Reflections"));
        assert_1.default.ok(context.includes("- [Tentative] User may like shorter replies."));
        console.log("✓ User isolation and end-to-end retrieval compatibility tests passed.");
    }
    finally {
        seraphinaPrompt_1.genAI.models.embedContent = origEmbedContent;
        qdrant_1.qdrant.search = origQdrantSearch;
        episodicMemorySchema_1.default.find = origEpiFind;
        semanticMemorySchema_1.default.find = origSemFind;
        relationshipStateSchema_1.default.findOne = origRelFindOne;
        reflectiveMemorySchema_1.default.find = origRefFind;
    }
    console.log("\nAll MEM-004 Confidence-Aware Retrieval Tests Passed Successfully!");
});
runTests().catch((err) => {
    console.error("MEM-004 retrieval tests failed:", err);
    process.exit(1);
});
