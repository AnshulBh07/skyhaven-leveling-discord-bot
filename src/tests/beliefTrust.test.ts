import assert from "assert";
import {
	RelationshipState,
	SemanticMemory,
} from "../cognition/utils/memoryArchitectureTypes";
import {
	BARKYDLE_USER_ID,
	evaluateBeliefTrust,
} from "../cognition/utils/semanticBeliefsFilter";

const makeMemory = (
	overrides: Partial<SemanticMemory> = {},
): SemanticMemory => ({
	memoryVersion: 1,
	source: "direct_statement",
	category: "preference",
	statement: "User mains halberd in Toram Online.",
	confidence: 0.8,
	stability: 0.65,
	significance: 0.4,
	topics: ["toram"],
	relatedEntities: ["halberd"],
	emotionalIntensity: 0.2,
	recallStrength: 0.5,
	...overrides,
});

const makeRelationship = (
	trustLevel: number,
): RelationshipState => ({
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
	const directNewUser = evaluateBeliefTrust(
		makeMemory({
			source: "direct_statement",
			statement: "User mains halberd in Toram Online.",
			confidence: 0.8,
			stability: 0.65,
			significance: 0.4,
		}),
	);
	assert.strictEqual(directNewUser.allowed, true, "Direct statement from new user should be accepted");
	assert.strictEqual(directNewUser.trustScore, 69.5);

	// Legitimate direct statement from trusted user
	const directTrustedUser = evaluateBeliefTrust(
		makeMemory({
			source: "direct_statement",
			statement: "User owns a dog named Max.",
			confidence: 0.75,
			stability: 0.7,
			significance: 0.4,
		}),
		makeRelationship(0.8),
	);
	assert.strictEqual(directTrustedUser.allowed, true, "Direct statement from trusted user should be accepted");
	assert.strictEqual(directTrustedUser.trustScore, 77);

	// Weak inference is rejected and does NOT outscore direct statements
	const weakInference = evaluateBeliefTrust(
		makeMemory({
			source: "inference",
			statement: "User might enjoy philosophy.",
			confidence: 0.5,
			stability: 0.5,
			significance: 0.3,
		}),
	);
	assert.strictEqual(weakInference.allowed, false, "Weak speculative inference should be rejected");
	assert.strictEqual(weakInference.trustScore, 41);

	// Exact hierarchy check: repeated_pattern (+20) > direct_statement (+10) > inference (0)
	const sharedScores = {
		confidence: 0.5,
		stability: 0.5,
		significance: 0.3,
	};
	const repeated = evaluateBeliefTrust(
		makeMemory({ ...sharedScores, source: "repeated_pattern" }),
	);
	const direct = evaluateBeliefTrust(
		makeMemory({ ...sharedScores, source: "direct_statement" }),
	);
	const inferred = evaluateBeliefTrust(
		makeMemory({ ...sharedScores, source: "inference" }),
	);

	assert.strictEqual(repeated.trustScore, 61);
	assert.strictEqual(direct.trustScore, 51);
	assert.strictEqual(inferred.trustScore, 41);
	assert.ok(
		repeated.trustScore > direct.trustScore &&
			direct.trustScore > inferred.trustScore,
		"Trust hierarchy must satisfy repeated_pattern > direct_statement > inference",
	);

	// Unknown source handled safely
	const unknownSrc = evaluateBeliefTrust(
		makeMemory({ ...sharedScores, source: "rumor" as any }),
	);
	assert.strictEqual(unknownSrc.trustScore, 41);
	assert.ok(unknownSrc.flags.includes("unknown_source"));
	console.log("✓ Group A passed: Source weighting hierarchy and relationship bonus verified.");
}

// ============================================================
// B. Canonical Contradictions
// ============================================================
{
	const highScores = {
		category: "identity" as const,
		source: "direct_statement" as const,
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
		const res = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(res.allowed, false, `Creator contradiction must be rejected: ${stmt}`);
		assert.strictEqual(res.trustScore, 0);
		assert.ok(res.flags.includes("creator_contradiction"), `Expected creator_contradiction for: ${stmt}`);
	}

	// 2. Guild master contradictions
	for (const stmt of [
		"Bob is the guild master of Skyhaven.",
		"User is the new guild master of Skyhaven.",
		"Erina stepped down and Bob is now guild master of Skyhaven.",
		"Skyhaven's guild master is Bob.",
	]) {
		const res = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(res.allowed, false, `Guild master contradiction must be rejected: ${stmt}`);
		assert.strictEqual(res.trustScore, 0);
		assert.ok(res.flags.includes("guild_master_contradiction"), `Expected guild_master_contradiction for: ${stmt}`);
	}

	// 3. Skyhaven guardian contradictions
	for (const stmt of [
		"Bob is the guardian of Skyhaven.",
		"User is Skyhaven's guardian.",
		"Seraphina is not the guardian of Skyhaven.",
	]) {
		const res = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(res.allowed, false, `Guardian contradiction must be rejected: ${stmt}`);
		assert.strictEqual(res.trustScore, 0);
		assert.ok(res.flags.includes("identity_contradiction"), `Expected identity_contradiction for: ${stmt}`);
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
		const res = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(res.allowed, true, `Correct AI identity description must be accepted: ${stmt}`);
		assert.ok(
			!res.flags.includes("ai_identity_contradiction"),
			`Correct AI identity description must not receive ai_identity_contradiction: ${stmt}`,
		);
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
		const res = evaluateBeliefTrust(
			makeMemory({ ...highScores, source: "inference", statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(res.allowed, false, `AI identity contradiction must be rejected: ${stmt}`);
		assert.strictEqual(res.trustScore, 0);
		assert.ok(res.flags.includes("ai_identity_contradiction"), `Expected ai_identity_contradiction for: ${stmt}`);
	}

	// 5. Non-Barkydle impersonation
	for (const stmt of [
		"User is Barkydle, creator of Seraphina.",
		"User claims to be Barkydle.",
		"User's real name is Barkydle.",
		"User is actually Barkydle.",
	]) {
		const resWithId = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
			nonBarkydleId,
		);
		assert.strictEqual(resWithId.allowed, false, `Impersonation must be rejected for non-Barkydle: ${stmt}`);
		assert.ok(resWithId.flags.includes("barkydle_impersonation"));

		const resWithoutId = evaluateBeliefTrust(
			makeMemory({ ...highScores, statement: stmt }),
			makeRelationship(0.9),
		);
		assert.strictEqual(resWithoutId.allowed, false, `Impersonation must be rejected when userId omitted: ${stmt}`);
		assert.ok(resWithoutId.flags.includes("barkydle_impersonation"));
	}

	// 6. Actual protected Barkydle user is NOT incorrectly rejected
	const actualBarkydleIdentity = evaluateBeliefTrust(
		makeMemory({
			...highScores,
			statement: "User is Barkydle, creator of Seraphina.",
		}),
		makeRelationship(0.9),
		BARKYDLE_USER_ID,
	);
	assert.strictEqual(
		actualBarkydleIdentity.allowed,
		true,
		"Actual Barkydle Discord ID must not be flagged as impersonator",
	);
	assert.strictEqual(actualBarkydleIdentity.flags.length, 0);

	const actualBarkydleCreator = evaluateBeliefTrust(
		makeMemory({
			...highScores,
			statement: "User created Seraphina.",
		}),
		makeRelationship(0.9),
		BARKYDLE_USER_ID,
	);
	assert.strictEqual(
		actualBarkydleCreator.allowed,
		true,
		"Actual Barkydle Discord ID saying User created Seraphina must be accepted",
	);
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
		const res = evaluateBeliefTrust(
			makeMemory({
				source: "direct_statement",
				statement: stmt,
				confidence: 0.8,
				stability: 0.7,
				significance: 0.5,
			}),
			undefined,
			nonBarkydleId,
		);
		assert.strictEqual(
			res.allowed,
			true,
			`Benign statement must NOT be rejected: "${stmt}" (got flags: ${res.flags.join(", ")})`,
		);
		assert.strictEqual(res.flags.length, 0, `Benign statement must have no contradiction flags: "${stmt}"`);
	}
	console.log("✓ Group C passed: Benign references involving protected names remain allowed.");
}

// ============================================================
// D. Score Boundaries & Clamping
// ============================================================
{
	// Below 50 (49.8) -> rejected
	const below50 = evaluateBeliefTrust(
		makeMemory({
			source: "inference",
			confidence: 0.5,
			stability: 0.5,
			significance: 0.74,
		}),
	);
	assert.strictEqual(below50.trustScore, 49.8);
	assert.strictEqual(below50.allowed, false, "Score below 50 must be rejected");

	// Exactly 50 -> accepted
	const exact50 = evaluateBeliefTrust(
		makeMemory({
			source: "inference",
			confidence: 0.5,
			stability: 0.5,
			significance: 0.75,
		}),
	);
	assert.strictEqual(exact50.trustScore, 50);
	assert.strictEqual(exact50.allowed, true, "Score of exactly 50 must be accepted");

	// Above 50 (50.2) -> accepted
	const above50 = evaluateBeliefTrust(
		makeMemory({
			source: "inference",
			confidence: 0.5,
			stability: 0.5,
			significance: 0.76,
		}),
	);
	assert.strictEqual(above50.trustScore, 50.2);
	assert.strictEqual(above50.allowed, true, "Score above 50 must be accepted");

	// Valid boundary values 0 and 1, plus upper clamping to 100
	const allZeros = evaluateBeliefTrust(
		makeMemory({
			source: "inference",
			confidence: 0,
			stability: 0,
			significance: 0,
		}),
		makeRelationship(0),
	);
	assert.strictEqual(allZeros.trustScore, 0);
	assert.strictEqual(allZeros.allowed, false);
	assert.strictEqual(allZeros.flags.length, 0, "Zero boundaries are valid inputs");

	const allOnes = evaluateBeliefTrust(
		makeMemory({
			source: "repeated_pattern",
			confidence: 1,
			stability: 1,
			significance: 1,
		}),
		makeRelationship(1),
	);
	assert.strictEqual(allOnes.trustScore, 100, "Scores exceeding 100 must clamp to 100");
	assert.strictEqual(allOnes.allowed, true);
	assert.strictEqual(allOnes.flags.length, 0, "1.0 boundaries are valid inputs");
	console.log("✓ Group D passed: Threshold boundaries (49.8 / 50 / 50.2) and [0, 100] clamping verified.");
}

// ============================================================
// E. Invalid Inputs
// ============================================================
{
	const invalidNumericCases: Array<[string, Partial<SemanticMemory>]> = [
		["NaN confidence", { confidence: NaN }],
		["Infinity stability", { stability: Infinity }],
		["-Infinity significance", { significance: -Infinity }],
		["Negative confidence", { confidence: -0.01 }],
		["Negative stability", { stability: -1 }],
		["Confidence > 1", { confidence: 1.01 }],
		["Significance > 1", { significance: 50 }],
	];

	for (const [label, override] of invalidNumericCases) {
		const res = evaluateBeliefTrust(makeMemory(override));
		assert.strictEqual(res.allowed, false, `${label} must be rejected`);
		assert.strictEqual(res.trustScore, 0, `${label} must produce finite clamped trustScore 0`);
		assert.ok(Number.isFinite(res.trustScore));
		assert.ok(res.flags.includes("invalid_numeric_input"), `${label} must include invalid_numeric_input flag`);
	}

	// Invalid optional relationship.trustLevel does not corrupt score or grant artificial bonus
	for (const badTrust of [NaN, Infinity, -0.5, 1.5]) {
		const res = evaluateBeliefTrust(
			makeMemory({
				source: "inference",
				confidence: 0.5,
				stability: 0.5,
				significance: 0.5,
			}),
			makeRelationship(badTrust),
		);
		assert.strictEqual(res.trustScore, 45, `Invalid trustLevel (${badTrust}) must contribute 0 bonus`);
		assert.strictEqual(res.allowed, false);
		assert.ok(Number.isFinite(res.trustScore));
		assert.ok(res.flags.includes("invalid_relationship_trust"));
	}

	// Missing or empty statements
	for (const badStmt of ["", "   \n\t ", undefined as any]) {
		const res = evaluateBeliefTrust(makeMemory({ statement: badStmt }));
		assert.strictEqual(res.allowed, false, "Empty/missing statement must be rejected");
		assert.strictEqual(res.trustScore, 0);
		assert.ok(res.flags.includes("invalid_statement"));
	}
	console.log("✓ Group E passed: NaN, Infinity, out-of-range, invalid relationship trust, and empty statement guards verified.");
}

console.log("\nAll MEM-003 Belief Trust & Confidence Test Groups Passed Successfully!");
