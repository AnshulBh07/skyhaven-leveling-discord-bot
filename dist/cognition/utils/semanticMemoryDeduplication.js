"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findContradictedSemanticCandidates = exports.computeReinforcedMemoryUpdate = exports.findDuplicateSemanticCandidate = exports.areCategoriesCompatible = exports.getCompatibleCategories = exports.normalizeSemanticStatement = exports.MISSING_INTERACTION_ID_COOLDOWN_MS = exports.MAX_PROCESSED_INTERACTION_IDS = exports.MAX_SEMANTIC_ENTITIES = exports.MAX_SEMANTIC_TOPICS = exports.REPEATED_PATTERN_MIN_CONFIRMATIONS = exports.INFERENCE_MAX_CONFIDENCE = exports.MIN_CONTRADICTION_CONFIDENCE = exports.SEMANTIC_CONTRADICTION_SIMILARITY_THRESHOLD = exports.SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD = void 0;
exports.SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD = 0.88;
exports.SEMANTIC_CONTRADICTION_SIMILARITY_THRESHOLD = 0.65;
exports.MIN_CONTRADICTION_CONFIDENCE = 0.7;
exports.INFERENCE_MAX_CONFIDENCE = 0.65;
exports.REPEATED_PATTERN_MIN_CONFIRMATIONS = 3;
exports.MAX_SEMANTIC_TOPICS = 12;
exports.MAX_SEMANTIC_ENTITIES = 12;
exports.MAX_PROCESSED_INTERACTION_IDS = 50;
exports.MISSING_INTERACTION_ID_COOLDOWN_MS = 5 * 60 * 1000;
const KNOWN_SEMANTIC_SOURCES = new Set([
    "direct_statement",
    "repeated_pattern",
    "inference",
]);
const COMPATIBLE_CATEGORY_GROUPS = [
    ["identity", "life_event"],
    ["preference", "interest"],
];
const NEGATIVE_POLARITY_PATTERN = /\b(not|no longer|no more|never|doesn't|does not|don't|do not|didn't|did not|isn't|is not|aren't|are not|wasn't|was not|weren't|were not|won't|will not|can't|cannot|couldn't|stopped|quit|gave up|dropped|dislike|dislikes|hates|hate|avoids|avoid)\b/;
const POSITIVE_POLARITY_PATTERN = /\b(likes|like|loves|love|prefers|prefer|enjoys|enjoy|favors|favor|mains|main|plays|play|uses|use|lives|live|resides|reside|works|work|is|are)\b/;
const TENTATIVE_STATEMENT_PATTERN = /\b(might|maybe|perhaps|possibly|thinking about|considering|wants to|want to|planning to|plans to|hoping to|probably|unsure|not sure)\b/;
const GENERIC_STOPWORDS = new Set([
    "a",
    "an",
    "the",
    "user",
    "users",
    "user's",
    "seraphina",
    "i",
    "me",
    "my",
    "they",
    "their",
    "them",
    "he",
    "she",
    "his",
    "her",
    "it",
    "its",
    "is",
    "are",
    "was",
    "were",
    "be",
    "been",
    "being",
    "to",
    "of",
    "in",
    "on",
    "at",
    "for",
    "with",
    "from",
    "by",
    "about",
    "as",
    "and",
    "or",
    "but",
    "that",
    "this",
    "these",
    "those",
    "very",
    "really",
    "also",
    "still",
    "currently",
    "now",
    "recently",
    "anymore",
    "usually",
    "often",
    "always",
    "sometimes",
    "likes",
    "like",
    "loves",
    "love",
    "prefers",
    "prefer",
    "enjoys",
    "enjoy",
    "favors",
    "favor",
    "using",
    "use",
    "uses",
    "playing",
    "play",
    "plays",
    "has",
    "have",
    "had",
    "does",
    "do",
    "did",
    "not",
    "no",
    "longer",
    "more",
    "never",
    "doesn't",
    "don't",
    "didn't",
    "isn't",
    "aren't",
    "wasn't",
    "weren't",
    "won't",
    "can't",
    "cannot",
    "couldn't",
    "dislikes",
    "dislike",
    "hates",
    "hate",
    "avoids",
    "avoid",
    "stopped",
    "quit",
    "dropped",
    "gave",
    "up",
]);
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
const isKnownSemanticSource = (source) => {
    return typeof source === "string" && KNOWN_SEMANTIC_SOURCES.has(source);
};
const isConfirmedSource = (source) => {
    return source === "direct_statement" || source === "repeated_pattern";
};
const normalizeSemanticStatement = (statement) => {
    if (typeof statement !== "string")
        return "";
    return statement
        .toLowerCase()
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[.,!?;:()"[\]{}]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
};
exports.normalizeSemanticStatement = normalizeSemanticStatement;
const getCompatibleCategories = (category) => {
    for (const group of COMPATIBLE_CATEGORY_GROUPS) {
        if (group.includes(category)) {
            return [...group];
        }
    }
    return [category];
};
exports.getCompatibleCategories = getCompatibleCategories;
const areCategoriesCompatible = (categoryA, categoryB) => {
    if (categoryA === categoryB)
        return true;
    return COMPATIBLE_CATEGORY_GROUPS.some((group) => group.includes(categoryA) &&
        group.includes(categoryB));
};
exports.areCategoriesCompatible = areCategoriesCompatible;
const getStatementPolarity = (normalizedStatement) => {
    if (!normalizedStatement)
        return "neutral";
    if (NEGATIVE_POLARITY_PATTERN.test(normalizedStatement))
        return "negative";
    if (POSITIVE_POLARITY_PATTERN.test(normalizedStatement))
        return "positive";
    return "neutral";
};
const hasPolarityConflict = (normA, normB) => {
    const polarityA = getStatementPolarity(normA);
    const polarityB = getStatementPolarity(normB);
    return ((polarityA === "positive" && polarityB === "negative") ||
        (polarityA === "negative" && polarityB === "positive"));
};
const isTentativeOrAmbiguousStatement = (statement) => {
    const normalized = (0, exports.normalizeSemanticStatement)(statement);
    return TENTATIVE_STATEMENT_PATTERN.test(normalized);
};
const extractNumbers = (normalizedStatement) => {
    const matches = normalizedStatement.match(/\b\d+(?:\.\d+)?\b/g);
    return matches ? Array.from(new Set(matches)).sort() : [];
};
const haveConflictingNumbers = (normA, normB) => {
    const numsA = extractNumbers(normA);
    const numsB = extractNumbers(normB);
    if (numsA.length === 0 || numsB.length === 0)
        return false;
    if (numsA.length !== numsB.length)
        return true;
    return numsA.some((value, idx) => value !== numsB[idx]);
};
const getMeaningfulTokens = (normalizedStatement) => {
    const tokens = normalizedStatement
        .split(" ")
        .map((token) => token.trim())
        .filter((token) => token.length > 1 && !GENERIC_STOPWORDS.has(token));
    return new Set(tokens);
};
const computeTokenOverlapStats = (tokensA, tokensB) => {
    if (tokensA.size === 0 || tokensB.size === 0) {
        return { overlap: 0, jaccard: 0, minRatio: 0 };
    }
    let overlap = 0;
    for (const token of tokensA) {
        if (tokensB.has(token))
            overlap++;
    }
    const unionSize = tokensA.size + tokensB.size - overlap;
    const minSize = Math.min(tokensA.size, tokensB.size);
    return {
        overlap,
        jaccard: unionSize > 0 ? overlap / unionSize : 0,
        minRatio: minSize > 0 ? overlap / minSize : 0,
    };
};
const cleanAttributeValue = (raw) => {
    return raw
        .replace(/\b(?:in toram online|in toram)\b/g, "")
        .replace(/\b(?:right now|currently|now|recently|anymore|these days)\b/g, "")
        .replace(/^(?:a|an|the)\s+/, "")
        .replace(/\s+/g, " ")
        .trim();
};
const extractExclusiveAttribute = (normalizedStatement) => {
    if (!normalizedStatement || NEGATIVE_POLARITY_PATTERN.test(normalizedStatement)) {
        return null;
    }
    // Residence / location
    const residenceMoveMatch = normalizedStatement.match(/\b(?:the user|user|i)\s+(?:recently\s+)?(?:moved|relocated)\s+(?:from\s+[a-z0-9\s'-]+?\s+)?to\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (residenceMoveMatch) {
        const value = cleanAttributeValue(residenceMoveMatch[1]);
        if (value)
            return { key: "location:residence", value };
    }
    const residenceLiveMatch = normalizedStatement.match(/\b(?:the user|user|i)\s+(?:currently\s+)?(?:lives?|resides?|is based|is living|stays?)\s+in\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (residenceLiveMatch) {
        const value = cleanAttributeValue(residenceLiveMatch[1]);
        if (value)
            return { key: "location:residence", value };
    }
    // Main weapon / class / build / role
    const mainSwitchMatch = normalizedStatement.match(/\b(?:the user|user|i)\s+(?:recently\s+)?(?:switched|changed)\s+(?:(?:their|my)\s+)?main(?:\s+(?:weapon|class|build|role))?\s+(?:from\s+[a-z0-9\s'-]+?\s+)?to\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (mainSwitchMatch) {
        const value = cleanAttributeValue(mainSwitchMatch[1]);
        if (value)
            return { key: "main:playstyle", value };
    }
    const mainNounMatch = normalizedStatement.match(/\b(?:the user's|user's|my)\s+main\s+(?:weapon|class|build|role)\s+is\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (mainNounMatch) {
        const value = cleanAttributeValue(mainNounMatch[1]);
        if (value)
            return { key: "main:playstyle", value };
    }
    const mainVerbMatch = normalizedStatement.match(/\b(?:the user|user|i)\s+(?:currently\s+)?mains?\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (mainVerbMatch) {
        const value = cleanAttributeValue(mainVerbMatch[1]);
        if (value)
            return { key: "main:playstyle", value };
    }
    // Single-valued favorite / primary slot
    const favoriteMatch = normalizedStatement.match(/\b(?:the user's|user's|my)\s+(?:favorite|favourite|primary)\s+(weapon|class|build|role|game|character|color|colour|food|drink|language|framework|os|timezone)\s+is\s+([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (favoriteMatch) {
        const rawSlot = favoriteMatch[1] === "colour" ? "color" : favoriteMatch[1];
        const value = cleanAttributeValue(favoriteMatch[2]);
        if (value)
            return { key: `favorite:${rawSlot}`, value };
    }
    // Personal single-valued identity attributes
    const personalAttrMatch = normalizedStatement.match(/\b(?:the user's|user's|my)\s+(timezone|time zone|job|occupation|profession|pronouns|preferred name|real name|age)\s+(?:is|are)\s+([a-z0-9][a-z0-9\s'/:+-]{1,40})$/);
    if (personalAttrMatch) {
        const slot = personalAttrMatch[1] === "time zone"
            ? "timezone"
            : personalAttrMatch[1] === "job" || personalAttrMatch[1] === "profession"
                ? "occupation"
                : personalAttrMatch[1];
        const value = cleanAttributeValue(personalAttrMatch[2]);
        if (value)
            return { key: `attr:${slot}`, value };
    }
    const occupationMatch = normalizedStatement.match(/\b(?:the user|user|i)\s+(?:currently\s+)?(?:works?|is working)\s+as\s+(?:an?\s+)?([a-z0-9][a-z0-9\s'-]{1,40})$/);
    if (occupationMatch) {
        const value = cleanAttributeValue(occupationMatch[1]);
        if (value)
            return { key: "attr:occupation", value };
    }
    return null;
};
const extractExplicitTransition = (normalizedStatement) => {
    const fromToMatch = normalizedStatement.match(/\b(?:switched|changed|moved)\s+(?:(?:their|my)\s+)?(?:[a-z]+\s+)?from\s+([a-z0-9][a-z0-9\s'-]{1,35}?)\s+to\s+([a-z0-9][a-z0-9\s'-]{1,35})$/);
    if (fromToMatch) {
        const oldValue = cleanAttributeValue(fromToMatch[1]);
        const newValue = cleanAttributeValue(fromToMatch[2]);
        if (oldValue && newValue && oldValue !== newValue) {
            return { oldValue, newValue };
        }
    }
    const insteadOfMatch = normalizedStatement.match(/\b(?:prefers?|uses?|plays?|mains?|chose|likes?)\s+([a-z0-9][a-z0-9\s'-]{1,35}?)\s+instead\s+of\s+([a-z0-9][a-z0-9\s'-]{1,35})$/);
    if (insteadOfMatch) {
        const newValue = cleanAttributeValue(insteadOfMatch[1]);
        const oldValue = cleanAttributeValue(insteadOfMatch[2]);
        if (oldValue && newValue && oldValue !== newValue) {
            return { oldValue, newValue };
        }
    }
    return null;
};
const containsWholePhrase = (haystack, phrase) => {
    if (!haystack || !phrase)
        return false;
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystack);
};
const normalizeEntityList = (items) => {
    if (!Array.isArray(items))
        return [];
    return items
        .map((item) => (0, exports.normalizeSemanticStatement)(item))
        .filter((item) => item.length > 0);
};
const haveDisjointEntities = (existing, incoming, existingNorm, incomingNorm) => {
    const existingEntities = normalizeEntityList(existing.relatedEntities);
    const incomingEntities = normalizeEntityList(incoming.relatedEntities);
    if (existingEntities.length === 0 || incomingEntities.length === 0) {
        return false;
    }
    const incomingSet = new Set(incomingEntities);
    const sharesEntity = existingEntities.some((entity) => incomingSet.has(entity));
    if (sharesEntity)
        return false;
    const mentionsAcross = existingEntities.some((entity) => containsWholePhrase(incomingNorm, entity)) ||
        incomingEntities.some((entity) => containsWholePhrase(existingNorm, entity));
    return !mentionsAcross;
};
const compareCandidatePriority = (a, b) => {
    const aCount = typeof a.reinforcementCount === "number" && Number.isFinite(a.reinforcementCount)
        ? a.reinforcementCount
        : 1;
    const bCount = typeof b.reinforcementCount === "number" && Number.isFinite(b.reinforcementCount)
        ? b.reinforcementCount
        : 1;
    if (bCount !== aCount)
        return bCount - aCount;
    const aConf = clampUnit(a.confidence, 0);
    const bConf = clampUnit(b.confidence, 0);
    if (bConf !== aConf)
        return bConf - aConf;
    const aUpdated = Number.isFinite(a.updatedAt) ? a.updatedAt : 0;
    const bUpdated = Number.isFinite(b.updatedAt) ? b.updatedAt : 0;
    if (bUpdated !== aUpdated)
        return bUpdated - aUpdated;
    return (a.vector_embed_id || "").localeCompare(b.vector_embed_id || "");
};
const mergeBoundedStringArray = (existing, incoming, maxLength) => {
    const result = [];
    const seen = new Set();
    const addItems = (items) => {
        if (!Array.isArray(items))
            return;
        for (const raw of items) {
            if (typeof raw !== "string")
                continue;
            const trimmed = raw.trim();
            if (!trimmed)
                continue;
            const key = trimmed.toLowerCase();
            if (seen.has(key))
                continue;
            if (result.length >= maxLength)
                break;
            seen.add(key);
            result.push(trimmed);
        }
    };
    addItems(existing);
    const baseCount = result.length;
    addItems(incoming);
    return {
        merged: result,
        changed: result.length !== baseCount,
    };
};
const findDuplicateSemanticCandidate = (incoming, candidates, scoreMap, userId, similarityThreshold = exports.SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD) => {
    const incomingNorm = (0, exports.normalizeSemanticStatement)(incoming.statement);
    if (!incomingNorm)
        return null;
    const eligible = candidates.filter((candidate) => candidate.user_id === userId &&
        candidate.isActive !== false &&
        (0, exports.areCategoriesCompatible)(candidate.category, incoming.category));
    if (eligible.length === 0)
        return null;
    // Priority 1: Exact normalized statement match
    const exactMatches = eligible.filter((candidate) => (0, exports.normalizeSemanticStatement)(candidate.statement) === incomingNorm);
    if (exactMatches.length > 0) {
        exactMatches.sort(compareCandidatePriority);
        const best = exactMatches[0];
        const vectorScore = best.vector_embed_id
            ? clampUnit(scoreMap.get(best.vector_embed_id), 1)
            : 1;
        return {
            candidate: best,
            matchType: "exact_normalized",
            vectorScore,
        };
    }
    // Priority 2: Conservative semantic similarity match
    const incomingTokens = getMeaningfulTokens(incomingNorm);
    const incomingAttr = extractExclusiveAttribute(incomingNorm);
    const incomingTransition = extractExplicitTransition(incomingNorm);
    // Explicit transitions ("switched from X to Y") represent changes, never duplicates
    if (incomingTransition)
        return null;
    const semanticMatches = [];
    for (const candidate of eligible) {
        const vectorScore = candidate.vector_embed_id
            ? clampUnit(scoreMap.get(candidate.vector_embed_id), 0)
            : 0;
        if (vectorScore < similarityThreshold)
            continue;
        const existingNorm = (0, exports.normalizeSemanticStatement)(candidate.statement);
        if (!existingNorm)
            continue;
        // Reject polarity conflicts, numeric differences, or disjoint entities
        if (hasPolarityConflict(existingNorm, incomingNorm))
            continue;
        if (haveConflictingNumbers(existingNorm, incomingNorm))
            continue;
        if (haveDisjointEntities(candidate, incoming, existingNorm, incomingNorm)) {
            continue;
        }
        // Reject conflicting exclusive attributes; accept matching exclusive attributes
        const existingAttr = extractExclusiveAttribute(existingNorm);
        if (existingAttr && incomingAttr && existingAttr.key === incomingAttr.key) {
            if (existingAttr.value !== incomingAttr.value)
                continue;
            semanticMatches.push({ candidate, vectorScore });
            continue;
        }
        // Require meaningful shared subject tokens to avoid merging unrelated facts
        const existingTokens = getMeaningfulTokens(existingNorm);
        const { overlap, jaccard } = computeTokenOverlapStats(existingTokens, incomingTokens);
        if (overlap >= 1 && jaccard >= 0.55) {
            semanticMatches.push({ candidate, vectorScore });
        }
    }
    if (semanticMatches.length === 0)
        return null;
    semanticMatches.sort((a, b) => {
        if (b.vectorScore !== a.vectorScore)
            return b.vectorScore - a.vectorScore;
        return compareCandidatePriority(a.candidate, b.candidate);
    });
    return {
        candidate: semanticMatches[0].candidate,
        matchType: "semantic_similarity",
        vectorScore: semanticMatches[0].vectorScore,
    };
};
exports.findDuplicateSemanticCandidate = findDuplicateSemanticCandidate;
const computeReinforcedMemoryUpdate = (existing, incoming, now = Date.now(), interactionId) => {
    var _a, _b;
    const cleanInteractionId = typeof interactionId === "string" && interactionId.trim().length > 0
        ? interactionId.trim()
        : undefined;
    const existingIds = Array.isArray(existing.processedInteractionIds)
        ? existing.processedInteractionIds
        : [];
    if (cleanInteractionId && existingIds.includes(cleanInteractionId)) {
        return {
            skipped: true,
            reason: "duplicate_interaction_id",
            shouldRefreshVector: false,
            update: null,
        };
    }
    if (typeof existing.updatedAt === "number" &&
        Number.isFinite(existing.updatedAt) &&
        now < existing.updatedAt) {
        return {
            skipped: true,
            reason: "stale_observation_older_than_existing",
            shouldRefreshVector: false,
            update: null,
        };
    }
    // Conservative handling when interaction ID is missing: never invent an ID,
    // and skip immediate retries within a conservative fallback window.
    if (!cleanInteractionId) {
        const lastObservedAt = (_b = (_a = existing.lastReinforcedAt) !== null && _a !== void 0 ? _a : existing.updatedAt) !== null && _b !== void 0 ? _b : existing.createdAt;
        if (typeof lastObservedAt === "number" &&
            Number.isFinite(lastObservedAt) &&
            now - lastObservedAt < exports.MISSING_INTERACTION_ID_COOLDOWN_MS) {
            return {
                skipped: true,
                reason: "missing_interaction_id_within_cooldown",
                shouldRefreshVector: false,
                update: null,
            };
        }
    }
    const existingCount = typeof existing.reinforcementCount === "number" &&
        Number.isFinite(existing.reinforcementCount) &&
        existing.reinforcementCount >= 1
        ? Math.floor(existing.reinforcementCount)
        : 1;
    const nextCount = existingCount + 1;
    const existingKnown = isKnownSemanticSource(existing.source);
    const incomingKnown = isKnownSemanticSource(incoming.source);
    let nextSource = existing.source;
    if (existingKnown && incomingKnown) {
        if (existing.source === "repeated_pattern") {
            nextSource = "repeated_pattern";
        }
        else if (existing.source === "direct_statement") {
            const distinctTrackedCount = cleanInteractionId
                ? existingIds.length + 1
                : existingIds.length;
            if (isConfirmedSource(incoming.source) &&
                Boolean(cleanInteractionId) &&
                nextCount >= exports.REPEATED_PATTERN_MIN_CONFIRMATIONS &&
                distinctTrackedCount >= 2) {
                nextSource = "repeated_pattern";
            }
            else {
                nextSource = "direct_statement";
            }
        }
        else if (existing.source === "inference") {
            if (isConfirmedSource(incoming.source)) {
                nextSource = "direct_statement";
            }
            else {
                nextSource = "inference";
            }
        }
    }
    const existingConf = clampUnit(existing.confidence, 0.5);
    const incomingConf = clampUnit(incoming.confidence, 0.5);
    const existingStab = clampUnit(existing.stability, 0.5);
    const existingSig = clampUnit(existing.significance, 0.5);
    let nextConfidence = existingConf;
    let nextStability = existingStab;
    let nextSignificance = existingSig;
    if (existingKnown && incomingKnown) {
        const decay = 1 / Math.sqrt(existingCount);
        if (existing.source === "inference" && nextSource === "direct_statement") {
            nextConfidence = clampUnit(Math.max(existingConf, incomingConf), existingConf);
            nextStability = clampUnit(existingStab + Math.min(0.08, (1 - existingStab) * 0.25 * decay), existingStab);
            nextSignificance = clampUnit(existingSig + Math.min(0.05, (1 - existingSig) * 0.15 * decay), existingSig);
        }
        else {
            const evidenceWeight = isConfirmedSource(incoming.source) ? 0.2 : 0.1;
            const confDelta = Math.min(0.08, (1 - existingConf) * evidenceWeight * decay);
            const stabDelta = Math.min(0.06, (1 - existingStab) * (evidenceWeight * 0.8) * decay);
            const sigDelta = Math.min(0.04, (1 - existingSig) * (evidenceWeight * 0.5) * decay);
            nextConfidence = clampUnit(existingConf + confDelta, existingConf);
            nextStability = clampUnit(existingStab + stabDelta, existingStab);
            nextSignificance = clampUnit(existingSig + sigDelta, existingSig);
        }
        // Inferences must never cross the MEM-004 tentative threshold (< 0.7) via repetition alone
        if (nextSource === "inference") {
            nextConfidence = Math.min(exports.INFERENCE_MAX_CONFIDENCE, nextConfidence);
        }
    }
    // Preserve existing statement unless a direct confirmation upgrades an inference
    const nextStatement = existing.source === "inference" &&
        nextSource === "direct_statement" &&
        typeof incoming.statement === "string" &&
        incoming.statement.trim().length > 0
        ? incoming.statement.trim()
        : existing.statement;
    const mergedTopics = mergeBoundedStringArray(existing.topics, incoming.topics, exports.MAX_SEMANTIC_TOPICS);
    const mergedEntities = mergeBoundedStringArray(existing.relatedEntities, incoming.relatedEntities, exports.MAX_SEMANTIC_ENTITIES);
    const shouldRefreshVector = nextStatement !== existing.statement ||
        nextSource !== existing.source ||
        mergedTopics.changed ||
        mergedEntities.changed;
    return {
        skipped: false,
        shouldRefreshVector,
        update: {
            source: nextSource,
            statement: nextStatement,
            confidence: nextConfidence,
            stability: nextStability,
            significance: nextSignificance,
            topics: mergedTopics.merged,
            relatedEntities: mergedEntities.merged,
            updatedAt: now,
            lastReinforcedAt: now,
            reinforcementCount: nextCount,
            vector_embed_id: existing.vector_embed_id,
        },
    };
};
exports.computeReinforcedMemoryUpdate = computeReinforcedMemoryUpdate;
const findContradictedSemanticCandidates = (incoming, candidates, scoreMap, userId, similarityThreshold = exports.SEMANTIC_CONTRADICTION_SIMILARITY_THRESHOLD) => {
    // Mandatory trust & confidence safeguards: inferences and low-confidence claims never supersede
    if (!isConfirmedSource(incoming.source))
        return [];
    if (clampUnit(incoming.confidence, 0) < exports.MIN_CONTRADICTION_CONFIDENCE)
        return [];
    if (isTentativeOrAmbiguousStatement(incoming.statement))
        return [];
    const incomingNorm = (0, exports.normalizeSemanticStatement)(incoming.statement);
    if (!incomingNorm)
        return [];
    const incomingAttr = extractExclusiveAttribute(incomingNorm);
    const incomingTransition = extractExplicitTransition(incomingNorm);
    const incomingTokens = getMeaningfulTokens(incomingNorm);
    const contradicted = [];
    for (const candidate of candidates) {
        if (candidate.user_id !== userId)
            continue;
        if (candidate.isActive === false)
            continue;
        if (!(0, exports.areCategoriesCompatible)(candidate.category, incoming.category))
            continue;
        const existingNorm = (0, exports.normalizeSemanticStatement)(candidate.statement);
        if (!existingNorm || existingNorm === incomingNorm)
            continue;
        const vectorScore = candidate.vector_embed_id
            ? clampUnit(scoreMap.get(candidate.vector_embed_id), 0)
            : 0;
        if (vectorScore < similarityThreshold)
            continue;
        // 1. Conflicting value for the same exclusive single-valued attribute (e.g. Delhi -> Mumbai)
        const existingAttr = extractExclusiveAttribute(existingNorm);
        if (existingAttr &&
            incomingAttr &&
            existingAttr.key === incomingAttr.key &&
            existingAttr.value !== incomingAttr.value) {
            contradicted.push(candidate);
            continue;
        }
        // 2. Explicit transition naming the replaced value ("switched from X to Y", "Y instead of X")
        if (incomingTransition &&
            containsWholePhrase(existingNorm, incomingTransition.oldValue) &&
            !containsWholePhrase(existingNorm, incomingTransition.newValue)) {
            contradicted.push(candidate);
            continue;
        }
        // 3. Clear polarity reversal / explicit negation on the same underlying proposition
        if (hasPolarityConflict(existingNorm, incomingNorm) &&
            !haveConflictingNumbers(existingNorm, incomingNorm) &&
            !haveDisjointEntities(candidate, incoming, existingNorm, incomingNorm)) {
            const existingTokens = getMeaningfulTokens(existingNorm);
            const { overlap, jaccard, minRatio } = computeTokenOverlapStats(existingTokens, incomingTokens);
            if (overlap >= 1 && minRatio >= 0.75 && jaccard >= 0.55) {
                contradicted.push(candidate);
            }
        }
    }
    return contradicted;
};
exports.findContradictedSemanticCandidates = findContradictedSemanticCandidates;
