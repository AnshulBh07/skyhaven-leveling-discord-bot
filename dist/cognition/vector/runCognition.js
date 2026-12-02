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
exports.runCognition = exports.handleSemanticMemory = exports.persistValidatedSemanticMemory = void 0;
const embeddingsTextBuilder_1 = require("../utils/embeddingsTextBuilder");
const memoryEvaluation_1 = require("../utils/memoryEvaluation");
const memoryExtractors_1 = require("./memoryExtractors");
const semanticBeliefsFilter_1 = require("../utils/semanticBeliefsFilter");
const inferEpisodicMemory_1 = require("../zodValidation/inferEpisodicMemory");
const inferReflectionMemory_1 = require("../zodValidation/inferReflectionMemory");
const inferRelationshipState_1 = require("../zodValidation/inferRelationshipState");
const inferSemanticMemory_1 = require("../zodValidation/inferSemanticMemory");
const generateEmbedding_1 = require("./generateEmbedding");
const qdrant_1 = require("./qdrant");
const semanticMemoryDeduplication_1 = require("../utils/semanticMemoryDeduplication");
const episodicMemorySchema_1 = __importDefault(require("../../models/cognition/episodicMemorySchema"));
const semanticMemorySchema_1 = __importDefault(require("../../models/cognition/semanticMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../../models/cognition/relationshipStateSchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../../models/cognition/reflectiveMemorySchema"));
const formRelationshipSate = (state) => {
    if (!state)
        return "User is a fresh user and has no old relationship with Seraphina";
    return `
		Existing Relationship State

		Overall Impression:
		${state.overallImpression}

		Emotional Associations:
		${state.emotionalAssociations.join(", ")}

		Perceived Traits:
		${state.perceivedTraits.join(", ")}

		Communication Patterns:
		${state.communicationPatterns.join(", ")}

		Attachment Level:
		${state.attachmentLevel.toFixed(2)}

		Trust Level:
		${state.trustLevel.toFixed(2)}

		Familiarity Level:
		${state.familiarityLevel.toFixed(2)}

		Emotional Safety:
		${state.emotionalSafety.toFixed(2)}

		Recurring Dynamics:
		${state.recurringDynamics.join(", ")}

		Inside Jokes:
		${state.insideJokes.join(", ")}

		Unresolved Tensions:
		${state.unresolvedTensions.join(", ")}

		Behavioral Expectations:
		${state.behavioralExpectations.join(", ")}

		Last Interaction Summary:
		${state.lastInteractionSummary}

		Relationship Narrative:
		${state.relationshipNarrative}
	`;
};
const handleEpisodicMemory = (interaction, user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const episodicResult = yield (0, memoryExtractors_1.extractEpisodicMemory)(interaction);
        const parsed = inferEpisodicMemory_1.episodicMemorySchema.safeParse(episodicResult);
        if (episodicResult && parsed.success) {
            console.log("Extracted episodic memory ");
            const memory = parsed.data;
            // now that our LLM response is valid we will create embeddings for the result
            const text = (0, embeddingsTextBuilder_1.buildEmbeddingText)(memory, "episodic");
            if (text.trim().length) {
                const vectorEmbed = yield (0, generateEmbedding_1.generateEmbedding)(text);
                if (vectorEmbed.length === qdrant_1.VECTOR_SIZE) {
                    // now save in vector db (qdrant)
                    const vectorID = crypto.randomUUID();
                    const qdrant_payload = {
                        userID: user_id,
                        type: "episodic",
                    };
                    yield (0, qdrant_1.insertVector)(vectorEmbed, "episodic_memories", vectorID, qdrant_payload);
                    try {
                        yield episodicMemorySchema_1.default.create(Object.assign(Object.assign({}, memory), { times_recalled: 0, createdAt: Date.now(), updatedAt: Date.now(), user_id: user_id, vector_embed_id: vectorID }));
                    }
                    catch (mongoErr) {
                        console.error("MongoDB write failed for episodic memory; rolling back Qdrant vector:", mongoErr);
                        const rolledBack = yield (0, qdrant_1.deleteVector)("episodic_memories", vectorID);
                        if (!rolledBack) {
                            console.error("Qdrant rollback failed for episodic memory; orphaned vector may remain:", { vectorID, user_id });
                        }
                        throw mongoErr;
                    }
                }
            }
        }
    }
    catch (err) {
        console.error("Error while handling episodic memory extraction and storage function : ", err);
    }
});
const persistValidatedSemanticMemory = (memory_1, user_id_1, interactionId_1, ...args_1) => __awaiter(void 0, [memory_1, user_id_1, interactionId_1, ...args_1], void 0, function* (memory, user_id, interactionId, now = Date.now()) {
    var _a;
    const normalizedInteractionId = typeof interactionId === "string" && interactionId.trim().length > 0
        ? interactionId.trim()
        : undefined;
    // Fast-path idempotency: if this interaction was already processed for this user, do nothing
    if (normalizedInteractionId) {
        const alreadyProcessed = (yield semanticMemorySchema_1.default.findOne({
            user_id: user_id,
            isActive: { $ne: false },
            processedInteractionIds: normalizedInteractionId,
        }).lean());
        if (alreadyProcessed) {
            return {
                action: "skipped",
                reason: "duplicate_interaction_id",
                memoryId: alreadyProcessed._id,
                vectorId: alreadyProcessed.vector_embed_id,
            };
        }
    }
    const text = (0, embeddingsTextBuilder_1.buildEmbeddingText)(memory, "semantic");
    if (!text.length) {
        return { action: "skipped", reason: "empty_embedding_text" };
    }
    const vectorEmbed = yield (0, generateEmbedding_1.generateEmbedding)(text);
    if (vectorEmbed.length !== qdrant_1.VECTOR_SIZE) {
        return { action: "skipped", reason: "invalid_embedding_size" };
    }
    // User-scoped candidate lookup across Qdrant and active MongoDB records
    const qdrantResults = yield (0, qdrant_1.searchVector)(vectorEmbed, user_id, "semantic_memories");
    const scoreMap = new Map(qdrantResults.map((r) => [r.id, r.score]));
    const vectorIDs = qdrantResults.map((r) => r.id);
    const compatibleCategories = (0, semanticMemoryDeduplication_1.getCompatibleCategories)(memory.category);
    const candidateFilter = vectorIDs.length
        ? {
            user_id: user_id,
            isActive: { $ne: false },
            $or: [
                { vector_embed_id: { $in: vectorIDs } },
                { category: { $in: compatibleCategories } },
            ],
        }
        : {
            user_id: user_id,
            isActive: { $ne: false },
            category: { $in: compatibleCategories },
        };
    const candidates = (yield semanticMemorySchema_1.default.find(candidateFilter).lean());
    // 1. Check for exact or conservative semantic duplicate to reinforce
    const duplicateMatch = (0, semanticMemoryDeduplication_1.findDuplicateSemanticCandidate)(memory, candidates, scoreMap, user_id);
    if (duplicateMatch) {
        const attemptReinforcement = (targetDoc, attemptNow) => __awaiter(void 0, void 0, void 0, function* () {
            const plan = (0, semanticMemoryDeduplication_1.computeReinforcedMemoryUpdate)(targetDoc, memory, attemptNow, normalizedInteractionId);
            if (plan.skipped || !plan.update) {
                return {
                    status: "skipped",
                    reason: plan.reason || "reinforcement_skipped",
                    plan,
                    updatedDoc: null,
                };
            }
            const atomicFilter = {
                user_id: user_id,
                isActive: { $ne: false },
            };
            if (targetDoc._id !== undefined) {
                atomicFilter._id = targetDoc._id;
            }
            else if (targetDoc.vector_embed_id) {
                atomicFilter.vector_embed_id = targetDoc.vector_embed_id;
            }
            if (normalizedInteractionId) {
                atomicFilter.processedInteractionIds = { $ne: normalizedInteractionId };
            }
            if (typeof targetDoc.updatedAt === "number" &&
                Number.isFinite(targetDoc.updatedAt)) {
                atomicFilter.updatedAt = targetDoc.updatedAt;
            }
            const reinforcementInc = typeof targetDoc.reinforcementCount === "number" &&
                Number.isFinite(targetDoc.reinforcementCount) &&
                targetDoc.reinforcementCount >= 1
                ? 1
                : 2;
            const atomicUpdate = {
                $set: {
                    source: plan.update.source,
                    statement: plan.update.statement,
                    confidence: plan.update.confidence,
                    stability: plan.update.stability,
                    significance: plan.update.significance,
                    topics: plan.update.topics,
                    relatedEntities: plan.update.relatedEntities,
                    updatedAt: plan.update.updatedAt,
                    lastReinforcedAt: plan.update.lastReinforcedAt,
                    isActive: true,
                },
                $inc: {
                    reinforcementCount: reinforcementInc,
                },
            };
            if (normalizedInteractionId) {
                atomicUpdate.$push = {
                    processedInteractionIds: {
                        $each: [normalizedInteractionId],
                        $slice: -semanticMemoryDeduplication_1.MAX_PROCESSED_INTERACTION_IDS,
                    },
                };
            }
            const updatedDoc = (yield semanticMemorySchema_1.default.findOneAndUpdate(atomicFilter, atomicUpdate, { new: true }));
            if (!updatedDoc) {
                return {
                    status: "conflict",
                    reason: "atomic_precondition_failed",
                    plan,
                    updatedDoc: null,
                };
            }
            return {
                status: "updated",
                reason: undefined,
                plan,
                updatedDoc,
            };
        });
        let targetDoc = duplicateMatch.candidate;
        let attempt = yield attemptReinforcement(targetDoc, now);
        // One optimistic-concurrency retry if another write updated the same document concurrently
        if (attempt.status === "conflict") {
            const freshLookupFilter = {
                user_id: user_id,
                isActive: { $ne: false },
            };
            if (targetDoc._id !== undefined) {
                freshLookupFilter._id = targetDoc._id;
            }
            else if (targetDoc.vector_embed_id) {
                freshLookupFilter.vector_embed_id = targetDoc.vector_embed_id;
            }
            const freshDoc = (yield semanticMemorySchema_1.default.findOne(freshLookupFilter).lean());
            if (freshDoc) {
                targetDoc = freshDoc;
                const retryNow = typeof freshDoc.updatedAt === "number" &&
                    Number.isFinite(freshDoc.updatedAt) &&
                    now === freshDoc.updatedAt
                    ? freshDoc.updatedAt + 1
                    : now;
                attempt = yield attemptReinforcement(targetDoc, retryNow);
            }
        }
        if (attempt.status !== "updated" || !attempt.updatedDoc) {
            return {
                action: "skipped",
                reason: attempt.reason || "atomic_precondition_failed",
                memoryId: targetDoc._id,
                vectorId: targetDoc.vector_embed_id,
            };
        }
        // Reuse existing vector_embed_id and already-computed embedding without adding extra API calls
        if (attempt.plan.shouldRefreshVector && targetDoc.vector_embed_id) {
            try {
                yield (0, qdrant_1.insertVector)(vectorEmbed, "semantic_memories", targetDoc.vector_embed_id, { userID: user_id, type: "semantic" });
            }
            catch (refreshErr) {
                console.error("Failed to refresh Qdrant vector during semantic reinforcement:", refreshErr);
            }
        }
        return {
            action: "reinforced",
            memoryId: (_a = attempt.updatedDoc._id) !== null && _a !== void 0 ? _a : targetDoc._id,
            vectorId: targetDoc.vector_embed_id,
        };
    }
    // 2. Identify conservative contradictions to soft-supersede after new memory persists
    const contradictedCandidates = (0, semanticMemoryDeduplication_1.findContradictedSemanticCandidates)(memory, candidates, scoreMap, user_id);
    // 3. Persist genuinely new memory (Qdrant first, then MongoDB, with explicit rollback reporting)
    const vectorID = crypto.randomUUID();
    const qdrant_payload = {
        userID: user_id,
        type: "semantic",
    };
    yield (0, qdrant_1.insertVector)(vectorEmbed, "semantic_memories", vectorID, qdrant_payload);
    let createdDoc;
    try {
        createdDoc = (yield semanticMemorySchema_1.default.create(Object.assign(Object.assign({}, memory), { times_recalled: 0, createdAt: now, updatedAt: now, user_id: user_id, vector_embed_id: vectorID, reinforcementCount: 1, lastReinforcedAt: now, isActive: true, processedInteractionIds: normalizedInteractionId
                ? [normalizedInteractionId]
                : [] })));
    }
    catch (mongoErr) {
        console.error("MongoDB write failed for semantic memory; rolling back Qdrant vector:", mongoErr);
        const rolledBack = yield (0, qdrant_1.deleteVector)("semantic_memories", vectorID);
        if (!rolledBack) {
            console.error("Qdrant rollback failed for semantic memory; orphaned vector may remain:", { vectorID, user_id });
            const rollbackErr = new Error(`MongoDB write failed and Qdrant rollback failed for vector ${vectorID}`);
            rollbackErr.cause = mongoErr;
            rollbackErr.rollbackFailed = true;
            throw rollbackErr;
        }
        throw mongoErr;
    }
    // 4. Soft-supersede contradicted records only after the replacement persisted cleanly
    const supersededIds = [];
    const supersedeFailures = [];
    const vectorCleanupFailures = [];
    const replacementRef = (createdDoc === null || createdDoc === void 0 ? void 0 : createdDoc._id) != null ? String(createdDoc._id) : vectorID;
    for (const contradicted of contradictedCandidates) {
        const supersedeFilter = {
            user_id: user_id,
            isActive: { $ne: false },
        };
        if (contradicted._id !== undefined) {
            supersedeFilter._id = contradicted._id;
        }
        else if (contradicted.vector_embed_id) {
            supersedeFilter.vector_embed_id = contradicted.vector_embed_id;
        }
        else {
            continue;
        }
        const candidateRef = contradicted._id != null
            ? String(contradicted._id)
            : contradicted.vector_embed_id || "";
        let supersededDoc = null;
        try {
            supersededDoc = yield semanticMemorySchema_1.default.findOneAndUpdate(supersedeFilter, {
                $set: {
                    isActive: false,
                    supersededBy: replacementRef,
                    updatedAt: now,
                },
            }, { new: true });
        }
        catch (supersedeErr) {
            console.error("Failed to soft-supersede contradicted semantic memory in MongoDB:", { candidateRef, user_id, error: supersedeErr });
            supersedeFailures.push(candidateRef);
            continue;
        }
        if (supersededDoc) {
            supersededIds.push(candidateRef);
            if (contradicted.vector_embed_id) {
                const deleted = yield (0, qdrant_1.deleteVector)("semantic_memories", contradicted.vector_embed_id);
                if (!deleted) {
                    console.error("Failed to delete superseded semantic memory vector from Qdrant:", { vectorID: contradicted.vector_embed_id, user_id });
                    vectorCleanupFailures.push(contradicted.vector_embed_id);
                }
            }
        }
    }
    return {
        action: "created",
        memoryId: createdDoc === null || createdDoc === void 0 ? void 0 : createdDoc._id,
        vectorId: vectorID,
        supersededIds,
        supersedeFailures,
        vectorCleanupFailures,
    };
});
exports.persistValidatedSemanticMemory = persistValidatedSemanticMemory;
const handleSemanticMemory = (interaction, user_id, interactionId) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const semanticResult = yield (0, memoryExtractors_1.extractSemanticMemory)(interaction);
        const parsed = inferSemanticMemory_1.semanticMemorySchema.safeParse(semanticResult);
        // if semantic results are valid we need to pass them through the filter that separates canonical truth
        if (semanticResult && parsed.success) {
            console.log("Extracted semantic memory ");
            const memory = Object.assign(Object.assign({}, parsed.data), { memoryVersion: (_a = semanticResult.memoryVersion) !== null && _a !== void 0 ? _a : 1 });
            // get relationship from db
            const relationshipState = (yield relationshipStateSchema_1.default.findOne({
                user_id: user_id,
            })) || undefined;
            const isValid = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(memory, relationshipState, user_id);
            if (!isValid.allowed) {
                console.info("Semantic memory rejected by trust filter:", {
                    trustScore: isValid.trustScore,
                    reason: isValid.reason,
                    flags: isValid.flags,
                    source: memory.source,
                    category: memory.category,
                });
                return;
            }
            yield (0, exports.persistValidatedSemanticMemory)(memory, user_id, interactionId);
        }
    }
    catch (err) {
        console.error("Error while extracting and storing semantic memories : ", err);
    }
});
exports.handleSemanticMemory = handleSemanticMemory;
const handleRelationshipMemory = (interaction, user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // fetch and create old relationship state
        const oldState = yield relationshipStateSchema_1.default.findOne({
            user_id: user_id,
        });
        const oldStateString = formRelationshipSate(oldState);
        const relationshipResult = yield (0, memoryExtractors_1.extractRelationshipMemory)(interaction, oldStateString);
        // check using zod validation if the json is valid , meets our needs
        const parsed = inferRelationshipState_1.relationshipMemorySchema.safeParse(relationshipResult);
        if (relationshipResult && parsed.success) {
            console.log("Extracted relationship memory ");
            yield relationshipStateSchema_1.default.findOneAndUpdate({ user_id: user_id }, {
                $set: Object.assign(Object.assign({}, relationshipResult), { updatedAt: Date.now(), user_id: user_id }),
                $setOnInsert: { createdAt: Date.now() },
            }, { upsert: true, new: true });
        }
    }
    catch (err) {
        console.error("Error while storing and extracting relationship memory state : ", err);
    }
});
const handleReflectionMemory = (interaction, user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const reflectionResult = yield (0, memoryExtractors_1.extractReflectionMemory)(interaction);
        const parsed = inferReflectionMemory_1.reflectiveMemorySchema.safeParse(reflectionResult);
        if (reflectionResult && parsed.success) {
            console.log("Extracted reflection memory ");
            yield reflectiveMemorySchema_1.default.create(Object.assign(Object.assign({}, reflectionResult), { updatedAt: Date.now(), user_id: user_id, createdAt: Date.now() }));
        }
    }
    catch (err) {
        console.error("Error while extracting and storing reflection memory : ", err);
    }
});
const runCognition = (interaction, user_id, interactionId) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // decide what type of memory it has to be
        const evaluated = yield (0, memoryEvaluation_1.evaluateMemory)(interaction);
        // console.log(evaluated);
        if (!evaluated || !evaluated.shouldCreateMemory)
            return;
        // let's make use of an async array for better aync orcestration, where we will identify async tasks that can take place, independently and group them together then use promise.all instead of await eveyrtime
        const cognitionTasks = [];
        // work depending on type of memorry
        if (evaluated.memoryTypes.episodic) {
            cognitionTasks.push(handleEpisodicMemory(interaction, user_id));
        }
        if (evaluated.memoryTypes.semantic) {
            cognitionTasks.push((0, exports.handleSemanticMemory)(interaction, user_id, interactionId));
        }
        // the following types are to be saved in db directly
        if (evaluated.memoryTypes.relationship) {
            cognitionTasks.push(handleRelationshipMemory(interaction, user_id));
        }
        if (evaluated.memoryTypes.reflectionCandidate) {
            cognitionTasks.push(handleReflectionMemory(interaction, user_id));
        }
        yield Promise.all(cognitionTasks);
    }
    catch (err) {
        console.error("Error while running cognition pipeline : ", err);
    }
});
exports.runCognition = runCognition;
