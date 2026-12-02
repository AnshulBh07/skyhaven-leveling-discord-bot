import assert from "assert";
import { zodTextFormat } from "openai/helpers/zod.mjs";
import { openai } from "../cognition/utils/openai";
import { extractEpisodicMemory } from "../cognition/vector/memoryExtractors";
import { qdrant } from "../cognition/vector/qdrant";
import { runCognition } from "../cognition/vector/runCognition";
import { episodicMemorySchema } from "../cognition/zodValidation/inferEpisodicMemory";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";

const makeValidEpisodic = (overrides: Record<string, any> = {}) => ({
	memoryVersion: 1,
	memorySource: "direct_interaction" as const,
	summary: "Celebrated clearing a guild raid event after weeks of effort.",
	sceneDescription: "Late-evening celebration in the guild hall chat.",
	perspective: "First-person",
	emotionalTone: "warm and relieved",
	emotions: {
		curiosity: 0.2,
		warmth: 0.85,
		sadness: null,
		concern: null,
		attachment: 0.6,
		admiration: 0.7,
		existentialWeight: 0,
	},
	emotionalIntensity: 0.65,
	internalResponse: "Felt proud seeing their persistence pay off.",
	interpretedMeaning: "Shared triumph strengthened camaraderie.",
	relationshipImpact: {
		trustShift: 0.08,
		attachmentShift: 0.06,
		familiarityShift: 0.07,
	},
	topics: ["guild raid", "teamwork"],
	peopleInvolved: ["Tester", "Seraphina"],
	significance: 0.75,
	recallStrength: 0.8,
	associatedMemories: [],
	narrativeTags: ["milestone", "bonding"],
	uncertainty: 0.15,
	retrievalMetadata: {
		semanticWeight: 0.5,
		emotionalWeight: 0.8,
		narrativeWeight: 0.75,
		relationshipWeight: 0.65,
	},
	...overrides,
});

const runTests = async () => {
	console.log("Starting Episodic Memory Schema Compatibility & Pipeline Tests...\n");

	// ============================================================
	// 1. OpenAI SDK zodTextFormat() compatibility verification
	// ============================================================
	{
		const format = zodTextFormat(episodicMemorySchema, "episodic_memory");
		assert.strictEqual(format.type, "json_schema");
		assert.strictEqual(format.name, "episodic_memory");
		assert.strictEqual(format.strict, true);

		const emotionsSchema = (format.schema as any).properties.emotions;
		const emotionKeys = [
			"curiosity",
			"warmth",
			"sadness",
			"concern",
			"attachment",
			"admiration",
			"existentialWeight",
		];
		assert.deepStrictEqual(
			[...emotionsSchema.required].sort(),
			[...emotionKeys].sort(),
			"All 7 emotion keys must be required in OpenAI strict JSON schema",
		);
		for (const key of emotionKeys) {
			const prop = emotionsSchema.properties[key];
			const hasNull =
				Array.isArray(prop.anyOf) && prop.anyOf.some((v: any) => v.type === "null");
			assert.strictEqual(
				hasNull,
				true,
				`Emotion field ${key} must be nullable in generated JSON schema`,
			);
		}

		// Verify unrelated required fields remain strictly non-nullable
		const rootProps = (format.schema as any).properties;
		assert.strictEqual(rootProps.summary.type, "string");
		assert.strictEqual(rootProps.emotionalIntensity.type, "number");
		console.log("✓ Test 1 passed: zodTextFormat() accepts episodicMemorySchema with strict schema intact.");
	}

	// ============================================================
	// 2. Valid outputs with null, zero, numeric, and omitted emotion fields
	// ============================================================
	{
		const withNullsAndZero = makeValidEpisodic();
		const parsed1 = episodicMemorySchema.safeParse(withNullsAndZero);
		assert.strictEqual(parsed1.success, true, "Valid episodic output with null and 0 emotions must parse");
		if (parsed1.success) {
			assert.strictEqual(parsed1.data.emotions.sadness, null, "Explicit null must be preserved");
			assert.strictEqual(parsed1.data.emotions.existentialWeight, 0, "Meaningful 0 must stay 0");
			assert.strictEqual(parsed1.data.emotions.warmth, 0.85, "Numeric emotion must stay intact");
		}

		// Omitted emotion keys (legacy/partial object compatibility)
		const withOmitted = makeValidEpisodic({
			emotions: { warmth: 0.7 },
		});
		const parsed2 = episodicMemorySchema.safeParse(withOmitted);
		assert.strictEqual(parsed2.success, true, "Omitted optional emotion keys must still parse");
		if (parsed2.success) {
			assert.strictEqual(parsed2.data.emotions.curiosity, undefined, "Omitted key must remain undefined");
			assert.strictEqual(parsed2.data.emotions.warmth, 0.7);
		}
		console.log("✓ Test 2 passed: Valid episodic outputs preserve null, 0, numeric, and omitted values.");
	}

	// ============================================================
	// 3. Invalid types, out-of-range bounds, and null on non-nullable fields rejected
	// ============================================================
	{
		// Out-of-range emotions
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { curiosity: 1.2 } })).success,
			false,
			"Emotion > 1 must be rejected",
		);
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { sadness: -0.05 } })).success,
			false,
			"Emotion < 0 must be rejected",
		);

		// Invalid emotion type
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ emotions: { warmth: "high" } })).success,
			false,
			"Non-numeric emotion must be rejected",
		);

		// Unrelated required fields must NOT accept null
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ summary: null })).success,
			false,
			"Required summary must reject null",
		);
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ emotionalIntensity: null })).success,
			false,
			"Required emotionalIntensity must reject null",
		);
		assert.strictEqual(
			episodicMemorySchema.safeParse(makeValidEpisodic({ memorySource: "unknown_source" })).success,
			false,
			"Invalid memorySource enum must be rejected",
		);
		assert.strictEqual(
			episodicMemorySchema.safeParse(
				makeValidEpisodic({
					relationshipImpact: { trustShift: 2, attachmentShift: 0, familiarityShift: 0 },
				}),
			).success,
			false,
			"Out-of-range relationshipImpact must be rejected",
		);
		console.log("✓ Test 3 passed: Invalid types, bounds, and null on required fields remain rejected.");
	}

	// ============================================================
	// 4. Extractor + runCognition offline episodic path verification
	// ============================================================
	const origOpenAiParse = openai.responses.parse;
	const origEmbedContent = genAI.models.embedContent;
	const origQdrantUpsert = qdrant.upsert;
	const origEpiCreate = EpisodicMemoryModel.create;

	try {
		const callSequence: string[] = [];
		const qdrantUpserts: Array<{ collection: string; points: any[] }> = [];
		const mongoCreated: any[] = [];
		const validPayload = makeValidEpisodic();

		(openai.responses as any).parse = async (req: any) => {
			const schemaName = req?.text?.format?.name || "unknown";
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
		};

		(genAI.models as any).embedContent = async () => ({
			embeddings: [{ values: new Array(768).fill(0.15) }],
		});
		(qdrant as any).upsert = async (collection: string, opts: any) => {
			qdrantUpserts.push({ collection, points: opts.points });
			return { status: "ok" };
		};
		(EpisodicMemoryModel as any).create = async (doc: any) => {
			mongoCreated.push(doc);
			return { _id: "epi_test_doc_1", ...doc };
		};

		// Direct extractor check
		const direct = await extractEpisodicMemory("test interaction");
		assert.ok(direct, "extractEpisodicMemory must succeed and return parsed memory");
		assert.strictEqual(direct?.emotions.sadness, null);
		assert.strictEqual(direct?.emotions.warmth, 0.85);

		// Full runCognition episodic branch check
		callSequence.length = 0;
		await runCognition(
			"## Current Speaker (Target User)\nTester\n\n## Current User Message\nTester: We finally cleared the raid tonight!\n\n## Seraphina's Actual Reply\nSeraphina: That was amazing!",
			"user_epi_offline_1",
			"interaction_epi_1",
		);

		assert.deepStrictEqual(
			callSequence,
			["memory_evaluation", "episodic_memory"],
			"runCognition must run evaluation then episodic extraction separately",
		);
		assert.strictEqual(qdrantUpserts.length, 1);
		assert.strictEqual(qdrantUpserts[0].collection, "episodic_memories");
		assert.deepStrictEqual(qdrantUpserts[0].points[0].payload, {
			userID: "user_epi_offline_1",
			type: "episodic",
		});
		assert.strictEqual(mongoCreated.length, 1);
		assert.strictEqual(mongoCreated[0].user_id, "user_epi_offline_1");
		assert.strictEqual(
			mongoCreated[0].vector_embed_id,
			qdrantUpserts[0].points[0].id,
			"MongoDB vector_embed_id must match Qdrant point ID",
		);

		console.log("✓ Test 4 passed: extractEpisodicMemory and runCognition episodic persistence path verified offline.");
	} finally {
		(openai.responses as any).parse = origOpenAiParse;
		(genAI.models as any).embedContent = origEmbedContent;
		(qdrant as any).upsert = origQdrantUpsert;
		(EpisodicMemoryModel as any).create = origEpiCreate;
	}

	console.log("\nAll Episodic Memory Schema Compatibility & Pipeline Tests Passed Successfully!");
};

runTests().catch((err) => {
	console.error("Episodic schema tests failed:", err);
	process.exit(1);
});
