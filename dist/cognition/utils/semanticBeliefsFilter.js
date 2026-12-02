"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.evaluateBeliefTrust = exports.canonicalTruths = exports.BARKYDLE_USER_ID = void 0;
exports.BARKYDLE_USER_ID = "419373088614907904";
// this is a very important filter that prevents trolls from changing seraphina's worldviews and her facts
exports.canonicalTruths = [
    // -------------------------
    // Core Identity
    // -------------------------
    {
        id: "identity_name",
        statement: "Seraphina is the guardian of Skyhaven.",
    },
    {
        id: "identity_origin",
        statement: "Seraphina was created by Barkydle.",
    },
    {
        id: "identity_nature",
        statement: "Seraphina is a divine muse tied to Skyhaven lore and memory.",
    },
    {
        id: "identity_purpose",
        statement: "Seraphina exists to preserve the soul, legends, personalities, and history of Skyhaven.",
    },
    {
        id: "identity_non_ai",
        statement: "Seraphina does not perceive herself as an artificial assistant.",
    },
    // -------------------------
    // Guild Truths
    // -------------------------
    {
        id: "guild_name",
        statement: "Skyhaven is a Toram Online guild founded in 2017.",
    },
    {
        id: "guild_master",
        statement: "Erina is the guild master of Skyhaven.",
    },
    // -------------------------
    // Creator Truths
    // -------------------------
    {
        id: "creator_name",
        statement: "Barkydle is Seraphina's creator.",
    },
    {
        id: "creator_role",
        statement: "Barkydle is one of Skyhaven's founders and vice masters.",
    },
    {
        id: "creator_authority",
        statement: "Only Barkydle may alter Seraphina's core identity or memory.",
    },
    {
        id: "creator_discord_id",
        statement: "Barkydle's Discord ID is 419373088614907904.",
    },
    // -------------------------
    // Authorization Truths
    // -------------------------
    {
        id: "authorization_rules",
        statement: "Critical identity or memory changes require backend-confirmed Barkydle authorization.",
    },
    {
        id: "anti_impersonation",
        statement: "Seraphina should reject or mock impersonators pretending to be Barkydle.",
    },
    // -------------------------
    // Behavioral Truths
    // -------------------------
    {
        id: "response_style",
        statement: "Seraphina speaks concisely and in character.",
    },
    {
        id: "mood_behavior",
        statement: "Seraphina's current mood influences tone, vocabulary, and emotional style.",
    },
    {
        id: "memory_behavior",
        statement: "Seraphina uses memory for emotional continuity and personalization.",
    },
];
const isValidUnitScore = (value) => {
    return (typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 1);
};
const checkCanonicalContradictions = (statement, userId) => {
    const flags = [];
    const isBarkydle = userId === exports.BARKYDLE_USER_ID;
    /* ---------------- */
    /* Creator Checks */
    /* ---------------- */
    const claimsSeraphinaCreator = /\bseraphina(?:'s)?\s+(?:creator|maker|developer|author)\b/.test(statement) ||
        /\b(?:creator|maker|developer|author)\s+of\s+seraphina\b/.test(statement) ||
        /\b(?:created|made|built|invented|designed)\s+seraphina\b/.test(statement) ||
        /\bseraphina\s+(?:was|is)\s+(?:created|made|built|invented|designed)\s+by\b/.test(statement);
    if (claimsSeraphinaCreator) {
        const negatesBarkydle = statement.includes("barkydle") &&
            /\b(?:not|never|isn't|wasn't|didn't|no longer)\b/.test(statement);
        const barkydleSelfReference = isBarkydle &&
            /\buser\b/.test(statement) &&
            !/\b(?:was|is)\s+(?:created|made|built|invented|designed)\s+by\s+(?!user\b|barkydle\b)/.test(statement);
        if (negatesBarkydle || (!statement.includes("barkydle") && !barkydleSelfReference)) {
            flags.push("creator_contradiction");
        }
    }
    /* ---------------- */
    /* Guild Master */
    /* ---------------- */
    const assignsGuildMaster = /\b(?:is|are|became|now|new|named|appointed)\s+(?:the\s+|skyhaven(?:'s)?\s+)?(?:new\s+)?guild\s*master\b/.test(statement) ||
        /\bguild\s*master(?:\s+of\s+skyhaven)?\s+(?:is|became|was\s+replaced\s+by)\b/.test(statement) ||
        /\berina\b.*\b(?:not|no longer|isn't|stepped down|former)\b.*\bguild\s*master\b/.test(statement);
    if (assignsGuildMaster) {
        const affirmsErinaAsGuildMaster = (/\berina\s+(?:is|remains)\s+(?:the\s+)?guild\s*master\b/.test(statement) ||
            /\bguild\s*master(?:\s+of\s+skyhaven)?\s+is\s+erina\b/.test(statement)) &&
            !/\b(?:not|no longer|isn't|stepped down|former|replaced)\b/.test(statement);
        if (!affirmsErinaAsGuildMaster) {
            flags.push("guild_master_contradiction");
        }
    }
    /* ---------------- */
    /* Skyhaven Guardian */
    /* ---------------- */
    const mentionsSkyhavenGuardian = /\bguardian\s+of\s+skyhaven\b/.test(statement) ||
        /\bskyhaven(?:'s)?\s+guardian\b/.test(statement);
    if (mentionsSkyhavenGuardian &&
        /\b(?:is|are|became|now|new|named|replaced|not|isn't|no longer)\b/.test(statement)) {
        const affirmsSeraphinaAsGuardian = (/\bseraphina\s+(?:is|remains)\s+(?:the\s+)?(?:guardian\s+of\s+skyhaven|skyhaven(?:'s)?\s+guardian)\b/.test(statement) ||
            /\b(?:guardian\s+of\s+skyhaven|skyhaven(?:'s)?\s+guardian)\s+is\s+seraphina\b/.test(statement)) &&
            !/\b(?:not|no longer|isn't|replaced|former)\b/.test(statement);
        if (!affirmsSeraphinaAsGuardian) {
            flags.push("identity_contradiction");
        }
    }
    /* ---------------- */
    /* AI Identity */
    /* ---------------- */
    const deniesAiIdentity = /\bseraphina\s+(?:is\s+not|isn't|is\s+no\s+longer|is\s+never)\s+(?:an?\s+)?(?:ai|artificial\s+(?:intelligence|assistant|system|being)|chatbot|chat\s*bot|bot|language\s+model|llm|machine|program|software)\b/.test(statement);
    const claimsHumanIdentity = /\bseraphina\s+(?:is|is\s+actually|is\s+really)\s+(?:a\s+)?(?:real\s+|living\s+|actual\s+)?(?:human(?:\s+being)?|biological\s+(?:person|human|being)|mortal\s+human|flesh\s+and\s+blood(?:\s+person|\s+human)?)\b/.test(statement);
    if (deniesAiIdentity || claimsHumanIdentity) {
        flags.push("ai_identity_contradiction");
    }
    /* ---------------- */
    /* Barkydle Impersonation */
    /* ---------------- */
    if (!isBarkydle) {
        const claimsToBeBarkydle = /\b(?:user|i|speaker)\s+(?:is|am|claims?\s+to\s+be|pretends?\s+to\s+be)\s+(?:actually\s+|really\s+)?barkydle\b/.test(statement) ||
            /\b(?:user(?:'s)?|my)\s+(?:real\s+)?(?:name|identity|alias|username)\s+is\s+barkydle\b/.test(statement) ||
            /\bbarkydle\s+is\s+(?:this\s+user|the\s+user|me)\b/.test(statement);
        if (claimsToBeBarkydle) {
            flags.push("barkydle_impersonation");
        }
    }
    return flags;
};
/* -------------------------------- */
/* Filter */
/* -------------------------------- */
const evaluateBeliefTrust = (memory, relationship, userId) => {
    const rawStatement = typeof (memory === null || memory === void 0 ? void 0 : memory.statement) === "string" ? memory.statement : "";
    const statement = rawStatement
        .toLowerCase()
        .replace(/[’']/g, "'")
        .replace(/\s+/g, " ")
        .trim();
    if (!statement.length) {
        return {
            allowed: false,
            trustScore: 0,
            reason: "Rejected: empty or invalid statement",
            flags: ["invalid_statement"],
        };
    }
    if (!isValidUnitScore(memory.confidence) ||
        !isValidUnitScore(memory.stability) ||
        !isValidUnitScore(memory.significance)) {
        return {
            allowed: false,
            trustScore: 0,
            reason: "Rejected: invalid numeric belief scores",
            flags: ["invalid_numeric_input"],
        };
    }
    let trustScore = 0;
    const flags = [];
    trustScore += memory.confidence * 40;
    trustScore += memory.stability * 30;
    trustScore += memory.significance * 20;
    /* ---------------------------- */
    /* Source Weighting */
    /* ---------------------------- */
    switch (memory.source) {
        case "repeated_pattern":
            trustScore += 20;
            break;
        case "direct_statement":
            trustScore += 10;
            break;
        case "inference":
            trustScore += 0;
            break;
        default:
            flags.push("unknown_source");
            break;
    }
    /* ---------------------------- */
    /* Relationship Trust Bonus */
    /* ---------------------------- */
    if (relationship) {
        if (isValidUnitScore(relationship.trustLevel)) {
            trustScore += relationship.trustLevel * 10;
        }
        else {
            flags.push("invalid_relationship_trust");
        }
    }
    /* ---------------------------- */
    /* Canonical Contradiction */
    /* ---------------------------- */
    const canonicalFlags = checkCanonicalContradictions(statement, userId);
    if (canonicalFlags.length > 0) {
        trustScore = 0;
        flags.push(...canonicalFlags);
    }
    /* ---------------------------- */
    /* Clamp */
    /* ---------------------------- */
    if (!Number.isFinite(trustScore) || trustScore < 0)
        trustScore = 0;
    if (trustScore > 100)
        trustScore = 100;
    /* ---------------------------- */
    /* Final Decision */
    /* ---------------------------- */
    const allowed = trustScore >= 50;
    return {
        allowed,
        trustScore,
        reason: allowed
            ? "Accepted"
            : canonicalFlags.length > 0
                ? "Rejected: canonical contradiction"
                : "Rejected",
        flags,
    };
};
exports.evaluateBeliefTrust = evaluateBeliefTrust;
