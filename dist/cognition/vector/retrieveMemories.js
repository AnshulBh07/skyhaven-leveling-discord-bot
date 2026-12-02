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
exports.retriveRelatedMemories = exports.selectAndFormatReflections = exports.formatSemanticMemoryEntry = exports.getRelevantEpisodicMemories = exports.getRelevantSemanticMemories = exports.getEpisodicScore = exports.getSemanticScore = void 0;
const episodicMemorySchema_1 = __importDefault(require("../../models/cognition/episodicMemorySchema"));
const reflectiveMemorySchema_1 = __importDefault(require("../../models/cognition/reflectiveMemorySchema"));
const relationshipStateSchema_1 = __importDefault(require("../../models/cognition/relationshipStateSchema"));
const semanticMemorySchema_1 = __importDefault(require("../../models/cognition/semanticMemorySchema"));
const generateEmbedding_1 = require("./generateEmbedding");
const qdrant_1 = require("./qdrant");
const clampUnit = (value, fallback = 0) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        return fallback;
    }
    if (value < 0)
        return 0;
    if (value > 1)
        return 1;
    return value;
};
const getRecencyScore = (timestamp, now) => {
    if (typeof timestamp !== "number" ||
        !Number.isFinite(timestamp) ||
        timestamp <= 0) {
        return 0;
    }
    const ageMs = Math.max(0, now - timestamp);
    const ageDays = ageMs / (24 * 60 * 60 * 1000);
    // Smooth bounded decay with 30-day half-life so older memories stay retrievable
    return 1 / (1 + ageDays / 30);
};
const getSemanticSourceScore = (source) => {
    switch (source) {
        case "repeated_pattern":
            return 1;
        case "direct_statement":
            return 0.6;
        case "inference":
        default:
            return 0;
    }
};
// Semantic weights (sum = 1.00):
// vectorScore (0.55) + confidence (0.18) + stability (0.12) + significance (0.10) + source (0.05)
// Emotional intensity is intentionally excluded from factual semantic scoring.
const getSemanticScore = (memory, vectorScore) => {
    const relevance = clampUnit(vectorScore, 0);
    const confidence = clampUnit(memory.confidence, 0);
    const stability = clampUnit(memory.stability, 0);
    const significance = clampUnit(memory.significance, 0);
    const sourceScore = getSemanticSourceScore(memory.source);
    return (relevance * 0.55 +
        confidence * 0.18 +
        stability * 0.12 +
        significance * 0.1 +
        sourceScore * 0.05);
};
exports.getSemanticScore = getSemanticScore;
// Episodic weights (sum = 1.00):
// vectorScore (0.50) + significance (0.15) + emotionalIntensity (0.12)
// + recallStrength (0.08) + certainty (1 - uncertainty) (0.08) + recency (0.07)
const getEpisodicScore = (memory, vectorScore, now = Date.now()) => {
    const relevance = clampUnit(vectorScore, 0);
    const significance = clampUnit(memory.significance, 0);
    const emotionalIntensity = clampUnit(memory.emotionalIntensity, 0);
    const recallStrength = clampUnit(memory.recallStrength, 0);
    // Conservative 0.5 default when uncertainty is missing avoids artificially boosting or zeroing out
    const uncertainty = clampUnit(memory.uncertainty, 0.5);
    const recency = getRecencyScore(memory.createdAt, now);
    return (relevance * 0.5 +
        significance * 0.15 +
        emotionalIntensity * 0.12 +
        recallStrength * 0.08 +
        (1 - uncertainty) * 0.08 +
        recency * 0.07);
};
exports.getEpisodicScore = getEpisodicScore;
const getReflectionScore = (reflection, now = Date.now()) => {
    var _a;
    const confidence = clampUnit(reflection.confidence, 0);
    const recency = getRecencyScore((_a = reflection.updatedAt) !== null && _a !== void 0 ? _a : reflection.createdAt, now);
    return confidence * 0.6 + recency * 0.4;
};
const getRelevantSemanticMemories = (memoryArr, scoreMap) => {
    const ranked = memoryArr.map((memory) => {
        const vectorScore = clampUnit(scoreMap.get(memory.vector_embed_id), 0);
        return Object.assign(Object.assign({}, memory), { vectorScore, finalScore: (0, exports.getSemanticScore)(memory, vectorScore) });
    });
    ranked.sort((a, b) => {
        if (b.finalScore !== a.finalScore)
            return b.finalScore - a.finalScore;
        if (b.vectorScore !== a.vectorScore)
            return b.vectorScore - a.vectorScore;
        const aCreated = Number.isFinite(a.createdAt) ? a.createdAt : 0;
        const bCreated = Number.isFinite(b.createdAt) ? b.createdAt : 0;
        if (bCreated !== aCreated)
            return bCreated - aCreated;
        return (a.vector_embed_id || "").localeCompare(b.vector_embed_id || "");
    });
    return ranked.slice(0, 5);
};
exports.getRelevantSemanticMemories = getRelevantSemanticMemories;
const getRelevantEpisodicMemories = (memoryArr, scoreMap, now = Date.now()) => {
    const ranked = memoryArr.map((memory) => {
        const vectorScore = clampUnit(scoreMap.get(memory.vector_embed_id), 0);
        return Object.assign(Object.assign({}, memory), { vectorScore, finalScore: (0, exports.getEpisodicScore)(memory, vectorScore, now) });
    });
    ranked.sort((a, b) => {
        if (b.finalScore !== a.finalScore)
            return b.finalScore - a.finalScore;
        if (b.vectorScore !== a.vectorScore)
            return b.vectorScore - a.vectorScore;
        const aCreated = Number.isFinite(a.createdAt) ? a.createdAt : 0;
        const bCreated = Number.isFinite(b.createdAt) ? b.createdAt : 0;
        if (bCreated !== aCreated)
            return bCreated - aCreated;
        return (a.vector_embed_id || "").localeCompare(b.vector_embed_id || "");
    });
    return ranked.slice(0, 5);
};
exports.getRelevantEpisodicMemories = getRelevantEpisodicMemories;
const formatSemanticMemoryEntry = (memory) => {
    const confidence = clampUnit(memory.confidence, 0);
    const isConfirmedSource = memory.source === "direct_statement" ||
        memory.source === "repeated_pattern";
    if (memory.source === "inference") {
        return confidence >= 0.7
            ? `[Inferred] ${memory.statement}`
            : `[Inferred, Tentative] ${memory.statement}`;
    }
    if (isConfirmedSource && confidence >= 0.7) {
        return memory.statement;
    }
    return `[Tentative] ${memory.statement}`;
};
exports.formatSemanticMemoryEntry = formatSemanticMemoryEntry;
const selectAndFormatReflections = (reflections, now = Date.now()) => {
    if (!reflections.length)
        return "";
    const ranked = [...reflections]
        .map((reflection) => ({
        reflection,
        score: getReflectionScore(reflection, now),
    }))
        .sort((a, b) => {
        if (b.score !== a.score)
            return b.score - a.score;
        const aUpdated = Number.isFinite(a.reflection.updatedAt)
            ? a.reflection.updatedAt
            : 0;
        const bUpdated = Number.isFinite(b.reflection.updatedAt)
            ? b.reflection.updatedAt
            : 0;
        if (bUpdated !== aUpdated)
            return bUpdated - aUpdated;
        return (a.reflection.selfObservation || "").localeCompare(b.reflection.selfObservation || "");
    })
        .slice(0, 3);
    return `
		## Personal Reflections

		${ranked
        .map(({ reflection }) => {
        const confidence = clampUnit(reflection.confidence, 0);
        const prefix = confidence >= 0.7 ? "" : "[Tentative] ";
        return `- ${prefix}${reflection.selfObservation}`;
    })
        .join("\n")}
		`;
};
exports.selectAndFormatReflections = selectAndFormatReflections;
const getRelatedQdrantMemories = (vectorEmbed, user_id, collectionName) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // we should have a maximum of 15 results from qdrant query
        const qdrantResults = (yield (0, qdrant_1.searchVector)(vectorEmbed, user_id, collectionName));
        const vectorIDs = qdrantResults.map((r) => r.id);
        if (vectorIDs.length === 0) {
            return "";
        }
        const scoreMap = new Map(qdrantResults.map((r) => [r.id, r.score]));
        let memoryContext = "";
        // now hit mongodb based on collection name
        if (collectionName === "episodic_memories") {
            const episodicMemories = (yield episodicMemorySchema_1.default.find({
                user_id: user_id,
                vector_embed_id: { $in: vectorIDs },
            }).lean());
            const topMemories = (0, exports.getRelevantEpisodicMemories)(episodicMemories, scoreMap);
            if (topMemories.length === 0) {
                return "";
            }
            memoryContext = `
				## Relevant Experiences

				${topMemories
                .map((memory) => `- ${memory.summary} (${memory.emotionalTone})`)
                .join("\n")}
				`;
        }
        if (collectionName === "semantic_memories") {
            const semanticMemories = (yield semanticMemorySchema_1.default.find({
                user_id: user_id,
                isActive: { $ne: false },
                vector_embed_id: { $in: vectorIDs },
            }).lean());
            const topMemories = (0, exports.getRelevantSemanticMemories)(semanticMemories, scoreMap);
            if (topMemories.length === 0) {
                return "";
            }
            memoryContext = `## Known Truths
            
            ${topMemories.map((memory) => (0, exports.formatSemanticMemoryEntry)(memory)).join("\n---\n")}`;
        }
        return memoryContext;
    }
    catch (err) {
        console.error("Error while fetching related episodic memories : ", err);
        return "";
    }
});
const getRelationshipContext = (user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const relationshipState = (yield relationshipStateSchema_1.default.findOne({
            user_id: user_id,
        }).lean());
        if (!relationshipState)
            return "";
        return `
		## Relationship Context

		- Overall impression: ${relationshipState.overallImpression}

		- User traits:
		${relationshipState.perceivedTraits
            .slice(0, 5)
            .map((t) => `  • ${t}`)
            .join("\n")}

		- Communication style:
		${relationshipState.communicationPatterns
            .slice(0, 3)
            .map((t) => `  • ${t}`)
            .join("\n")}

		- Shared dynamics:
		${relationshipState.recurringDynamics
            .slice(0, 3)
            .map((t) => `  • ${t}`)
            .join("\n")}

		${relationshipState.insideJokes.length
            ? `
		- Inside jokes:
		${relationshipState.insideJokes
                .slice(0, 3)
                .map((j) => `  • ${j}`)
                .join("\n")}
		`
            : ""}
		`;
    }
    catch (err) {
        console.error("Error while making relationship context : ", err);
        return "";
    }
});
const getReflectionContext = (user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const reflectionMemories = (yield reflectiveMemorySchema_1.default.find({
            user_id: user_id,
        })
            .sort({ updatedAt: -1 })
            .limit(10)
            .lean());
        return (0, exports.selectAndFormatReflections)(reflectionMemories);
    }
    catch (err) {
        console.error("Error while forming reflection context : ", err);
        return "";
    }
});
// here we will retrieve all related memory layers and form context for each
const retriveRelatedMemories = (interaction, user_id) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // genereate vector embedding first we need a point that can be placed on scatter plot to find all the nearby plots
        const vectorEmbed = yield (0, generateEmbedding_1.generateEmbedding)(interaction);
        if (!vectorEmbed.length)
            return "";
        // use promise.all() for parallel execution and add await so only proceeds after all resolved in porallel
        const [episodicContext, semanticContext, relationshipContext, reflectionContext,] = yield Promise.all([
            getRelatedQdrantMemories(vectorEmbed, user_id, "episodic_memories"),
            getRelatedQdrantMemories(vectorEmbed, user_id, "semantic_memories"),
            getRelationshipContext(user_id),
            getReflectionContext(user_id),
        ]);
        const retrievedMemories = [
            episodicContext,
            semanticContext,
            relationshipContext,
            reflectionContext,
        ]
            .filter((section) => section.trim().length > 0)
            .join("\n");
        return retrievedMemories;
    }
    catch (err) {
        console.error("Error while retrieving related memories : ", err);
        return "";
    }
});
exports.retriveRelatedMemories = retriveRelatedMemories;
