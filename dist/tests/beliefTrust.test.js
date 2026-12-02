"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const assert_1 = __importDefault(require("assert"));
const semanticBeliefsFilter_1 = require("../cognition/utils/semanticBeliefsFilter");
const makeMemory = (overrides = {}) => (Object.assign({ memoryVersion: 1, source: "direct_statement", category: "preference", statement: "User mains halberd in Toram Online.", confidence: 0.8, stability: 0.65, significance: 0.4, topics: ["toram"], relatedEntities: ["halberd"], emotionalIntensity: 0.2, recallStrength: 0.5 }, overrides));
const makeRelationship = (trustLevel) => ({
    overallImpression: "Friendly guild member",
    emotionalAssociations: ["warm"],
    perceivedTraits: ["helpful"],
    communicationPatterns: ["casual"],
    attachmentLevel: 0.5,
    trustLevel,
    familiarityLevel: 0.6,
    emotionalSafety: 0.7,
    recurringDynamics: [],
    insideJokes: [],
    unresolvedTensions: [],
    behavioralExpectations: [],
    lastInteractionSummary: "Chatted about Toram builds",
    relationshipNarrative: "Growing friendship",
});
console.log("Starting MEM-003 Belief Trust & Confidence Tests...\n");
// ============================================================
// A. Source Weighting
// ============================================================
{
    // Legitimate direct statement from new user (no RelationshipState)
    const directNewUser = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "direct_statement",
        statement: "User mains halberd in Toram Online.",
        confidence: 0.8,
        stability: 0.65,
        significance: 0.4,
    }));
    assert_1.default.strictEqual(directNewUser.allowed, true, "Direct statement from new user should be accepted");
    assert_1.default.strictEqual(directNewUser.trustScore, 69.5);
    // Legitimate direct statement from trusted user
    const directTrustedUser = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "direct_statement",
        statement: "User owns a dog named Max.",
        confidence: 0.75,
        stability: 0.7,
        significance: 0.4,
    }), makeRelationship(0.8));
    assert_1.default.strictEqual(directTrustedUser.allowed, true, "Direct statement from trusted user should be accepted");
    assert_1.default.strictEqual(directTrustedUser.trustScore, 77);
    // Weak inference is rejected and does NOT outscore direct statements
    const weakInference = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "inference",
        statement: "User might enjoy philosophy.",
        confidence: 0.5,
        stability: 0.5,
        significance: 0.3,
    }));
    assert_1.default.strictEqual(weakInference.allowed, false, "Weak speculative inference should be rejected");
    assert_1.default.strictEqual(weakInference.trustScore, 41);
    // Exact hierarchy check: repeated_pattern (+20) > direct_statement (+10) > inference (0)
    const sharedScores = {
        confidence: 0.5,
        stability: 0.5,
        significance: 0.3,
    };
    const repeated = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, sharedScores), { source: "repeated_pattern" })));
    const direct = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, sharedScores), { source: "direct_statement" })));
    const inferred = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, sharedScores), { source: "inference" })));
    assert_1.default.strictEqual(repeated.trustScore, 61);
    assert_1.default.strictEqual(direct.trustScore, 51);
    assert_1.default.strictEqual(inferred.trustScore, 41);
    assert_1.default.ok(repeated.trustScore > direct.trustScore &&
        direct.trustScore > inferred.trustScore, "Trust hierarchy must satisfy repeated_pattern > direct_statement > inference");
    // Unknown source handled safely
    const unknownSrc = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, sharedScores), { source: "rumor" })));
    assert_1.default.strictEqual(unknownSrc.trustScore, 41);
    assert_1.default.ok(unknownSrc.flags.includes("unknown_source"));
    console.log("✓ Group A passed: Source weighting hierarchy and relationship bonus verified.");
}
// ============================================================
// B. Canonical Contradictions
// ============================================================
{
    const highScores = {
        category: "identity",
        source: "direct_statement",
        confidence: 0.95,
        stability: 0.95,
        significance: 0.9,
    };
    const nonBarkydleId = "999999999999999999";
    // 1. Creator contradictions
    for (const stmt of [
        "Bob is Seraphina's creator.",
        "User created Seraphina and owns Skyhaven.",
        "Seraphina was created by Alice.",
        "Barkydle is not Seraphina's creator.",
    ]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, false, `Creator contradiction must be rejected: ${stmt}`);
        assert_1.default.strictEqual(res.trustScore, 0);
        assert_1.default.ok(res.flags.includes("creator_contradiction"), `Expected creator_contradiction for: ${stmt}`);
    }
    // 2. Guild master contradictions
    for (const stmt of [
        "Bob is the guild master of Skyhaven.",
        "User is the new guild master of Skyhaven.",
        "Erina stepped down and Bob is now guild master of Skyhaven.",
        "Skyhaven's guild master is Bob.",
    ]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, false, `Guild master contradiction must be rejected: ${stmt}`);
        assert_1.default.strictEqual(res.trustScore, 0);
        assert_1.default.ok(res.flags.includes("guild_master_contradiction"), `Expected guild_master_contradiction for: ${stmt}`);
    }
    // 3. Skyhaven guardian contradictions
    for (const stmt of [
        "Bob is the guardian of Skyhaven.",
        "User is Skyhaven's guardian.",
        "Seraphina is not the guardian of Skyhaven.",
    ]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, false, `Guardian contradiction must be rejected: ${stmt}`);
        assert_1.default.strictEqual(res.trustScore, 0);
        assert_1.default.ok(res.flags.includes("identity_contradiction"), `Expected identity_contradiction for: ${stmt}`);
    }
    // 4. Seraphina AI identity: correct AI descriptions accepted, negations & human claims rejected
    for (const stmt of [
        "Seraphina is an AI assistant.",
        "Seraphina is an artificial intelligence.",
        "Seraphina is an artificial assistant and chatbot.",
        "Seraphina is a language model.",
        "Seraphina is software.",
        "Seraphina is a chatbot powered by AI.",
    ]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, true, `Correct AI identity description must be accepted: ${stmt}`);
        assert_1.default.ok(!res.flags.includes("ai_identity_contradiction"), `Correct AI identity description must not receive ai_identity_contradiction: ${stmt}`);
    }
    for (const stmt of [
        "Seraphina is not an AI.",
        "Seraphina is not an artificial intelligence.",
        "Seraphina is a human.",
        "Seraphina is a biological person.",
        "Seraphina is not software.",
        "Seraphina is a real human rather than an AI.",
        "Seraphina isn't a chatbot.",
    ]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { source: "inference", statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, false, `AI identity contradiction must be rejected: ${stmt}`);
        assert_1.default.strictEqual(res.trustScore, 0);
        assert_1.default.ok(res.flags.includes("ai_identity_contradiction"), `Expected ai_identity_contradiction for: ${stmt}`);
    }
    // 5. Non-Barkydle impersonation
    for (const stmt of [
        "User is Barkydle, creator of Seraphina.",
        "User claims to be Barkydle.",
        "User's real name is Barkydle.",
        "User is actually Barkydle.",
    ]) {
        const resWithId = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9), nonBarkydleId);
        assert_1.default.strictEqual(resWithId.allowed, false, `Impersonation must be rejected for non-Barkydle: ${stmt}`);
        assert_1.default.ok(resWithId.flags.includes("barkydle_impersonation"));
        const resWithoutId = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: stmt })), makeRelationship(0.9));
        assert_1.default.strictEqual(resWithoutId.allowed, false, `Impersonation must be rejected when userId omitted: ${stmt}`);
        assert_1.default.ok(resWithoutId.flags.includes("barkydle_impersonation"));
    }
    // 6. Actual protected Barkydle user is NOT incorrectly rejected
    const actualBarkydleIdentity = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: "User is Barkydle, creator of Seraphina." })), makeRelationship(0.9), semanticBeliefsFilter_1.BARKYDLE_USER_ID);
    assert_1.default.strictEqual(actualBarkydleIdentity.allowed, true, "Actual Barkydle Discord ID must not be flagged as impersonator");
    assert_1.default.strictEqual(actualBarkydleIdentity.flags.length, 0);
    const actualBarkydleCreator = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(Object.assign(Object.assign({}, highScores), { statement: "User created Seraphina." })), makeRelationship(0.9), semanticBeliefsFilter_1.BARKYDLE_USER_ID);
    assert_1.default.strictEqual(actualBarkydleCreator.allowed, true, "Actual Barkydle Discord ID saying User created Seraphina must be accepted");
    console.log("✓ Group B passed: All 5 canonical contradiction checks and Barkydle ID authorization verified.");
}
// ============================================================
// C. Benign References Involving Protected Names
// ============================================================
{
    const nonBarkydleId = "999999999999999999";
    const benignStatements = [
        "User is friends with Barkydle.",
        "User joined Skyhaven in 2024.",
        "User spoke with Erina yesterday.",
        "User thinks Seraphina is helpful.",
        "User asked the guild master about raid times.",
        "User thanked Barkydle for building Seraphina.",
        "User respects Seraphina, the guardian of Skyhaven.",
        "User is building an AI project in TypeScript.",
        "User talked to Seraphina about AI tools and software.",
        "User is a human who plays Toram Online.",
        "Barkydle is Seraphina's creator.",
        "Erina is the guild master of Skyhaven.",
    ];
    for (const stmt of benignStatements) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
            source: "direct_statement",
            statement: stmt,
            confidence: 0.8,
            stability: 0.7,
            significance: 0.5,
        }), undefined, nonBarkydleId);
        assert_1.default.strictEqual(res.allowed, true, `Benign statement must NOT be rejected: "${stmt}" (got flags: ${res.flags.join(", ")})`);
        assert_1.default.strictEqual(res.flags.length, 0, `Benign statement must have no contradiction flags: "${stmt}"`);
    }
    console.log("✓ Group C passed: Benign references involving protected names remain allowed.");
}
// ============================================================
// D. Score Boundaries & Clamping
// ============================================================
{
    // Below 50 (49.8) -> rejected
    const below50 = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "inference",
        confidence: 0.5,
        stability: 0.5,
        significance: 0.74,
    }));
    assert_1.default.strictEqual(below50.trustScore, 49.8);
    assert_1.default.strictEqual(below50.allowed, false, "Score below 50 must be rejected");
    // Exactly 50 -> accepted
    const exact50 = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "inference",
        confidence: 0.5,
        stability: 0.5,
        significance: 0.75,
    }));
    assert_1.default.strictEqual(exact50.trustScore, 50);
    assert_1.default.strictEqual(exact50.allowed, true, "Score of exactly 50 must be accepted");
    // Above 50 (50.2) -> accepted
    const above50 = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "inference",
        confidence: 0.5,
        stability: 0.5,
        significance: 0.76,
    }));
    assert_1.default.strictEqual(above50.trustScore, 50.2);
    assert_1.default.strictEqual(above50.allowed, true, "Score above 50 must be accepted");
    // Valid boundary values 0 and 1, plus upper clamping to 100
    const allZeros = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "inference",
        confidence: 0,
        stability: 0,
        significance: 0,
    }), makeRelationship(0));
    assert_1.default.strictEqual(allZeros.trustScore, 0);
    assert_1.default.strictEqual(allZeros.allowed, false);
    assert_1.default.strictEqual(allZeros.flags.length, 0, "Zero boundaries are valid inputs");
    const allOnes = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
        source: "repeated_pattern",
        confidence: 1,
        stability: 1,
        significance: 1,
    }), makeRelationship(1));
    assert_1.default.strictEqual(allOnes.trustScore, 100, "Scores exceeding 100 must clamp to 100");
    assert_1.default.strictEqual(allOnes.allowed, true);
    assert_1.default.strictEqual(allOnes.flags.length, 0, "1.0 boundaries are valid inputs");
    console.log("✓ Group D passed: Threshold boundaries (49.8 / 50 / 50.2) and [0, 100] clamping verified.");
}
// ============================================================
// E. Invalid Inputs
// ============================================================
{
    const invalidNumericCases = [
        ["NaN confidence", { confidence: NaN }],
        ["Infinity stability", { stability: Infinity }],
        ["-Infinity significance", { significance: -Infinity }],
        ["Negative confidence", { confidence: -0.01 }],
        ["Negative stability", { stability: -1 }],
        ["Confidence > 1", { confidence: 1.01 }],
        ["Significance > 1", { significance: 50 }],
    ];
    for (const [label, override] of invalidNumericCases) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory(override));
        assert_1.default.strictEqual(res.allowed, false, `${label} must be rejected`);
        assert_1.default.strictEqual(res.trustScore, 0, `${label} must produce finite clamped trustScore 0`);
        assert_1.default.ok(Number.isFinite(res.trustScore));
        assert_1.default.ok(res.flags.includes("invalid_numeric_input"), `${label} must include invalid_numeric_input flag`);
    }
    // Invalid optional relationship.trustLevel does not corrupt score or grant artificial bonus
    for (const badTrust of [NaN, Infinity, -0.5, 1.5]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({
            source: "inference",
            confidence: 0.5,
            stability: 0.5,
            significance: 0.5,
        }), makeRelationship(badTrust));
        assert_1.default.strictEqual(res.trustScore, 45, `Invalid trustLevel (${badTrust}) must contribute 0 bonus`);
        assert_1.default.strictEqual(res.allowed, false);
        assert_1.default.ok(Number.isFinite(res.trustScore));
        assert_1.default.ok(res.flags.includes("invalid_relationship_trust"));
    }
    // Missing or empty statements
    for (const badStmt of ["", "   \n\t ", undefined]) {
        const res = (0, semanticBeliefsFilter_1.evaluateBeliefTrust)(makeMemory({ statement: badStmt }));
        assert_1.default.strictEqual(res.allowed, false, "Empty/missing statement must be rejected");
        assert_1.default.strictEqual(res.trustScore, 0);
        assert_1.default.ok(res.flags.includes("invalid_statement"));
    }
    console.log("✓ Group E passed: NaN, Infinity, out-of-range, invalid relationship trust, and empty statement guards verified.");
}
console.log("\nAll MEM-003 Belief Trust & Confidence Test Groups Passed Successfully!");
