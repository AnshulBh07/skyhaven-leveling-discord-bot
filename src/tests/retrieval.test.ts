import assert from "assert";
import {
	StoredEpisodicMemory,
	StoredReflectionMemory,
	StoredSemanticMemory,
} from "../cognition/utils/memoryArchitectureTypes";
import { qdrant } from "../cognition/vector/qdrant";
import {
	formatSemanticMemoryEntry,
	getEpisodicScore,
	getRelevantEpisodicMemories,
	getRelevantSemanticMemories,
	getSemanticScore,
	retriveRelatedMemories,
	selectAndFormatReflections,
} from "../cognition/vector/retrieveMemories";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../models/cognition/semanticMemorySchema";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";

const NOW = 1_750_000_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const makeSemantic = (
	overrides: Partial<StoredSemanticMemory> = {},
): StoredSemanticMemory => ({
	memoryVersion: 1,
	source: "direct_statement",
	category: "preference",
	statement: "User mains halberd in Toram Online.",
	confidence: 0.85,
	stability: 0.8,
	significance: 0.5,
	topics: ["toram"],
	relatedEntities: ["halberd"],
	emotionalIntensity: 0.15,
	recallStrength: 0.5,
	user_id: "user_1",
	createdAt: NOW - 5 * DAY_MS,
	updatedAt: NOW - 5 * DAY_MS,
	times_recalled: 0,
	vector_embed_id: "sem_1",
	...overrides,
});

const makeEpisodic = (
	overrides: Partial<StoredEpisodicMemory> = {},
): StoredEpisodicMemory => ({
	memoryVersion: 1,
	memorySource: "direct_interaction",
	summary: "Celebrated clearing a tough guild raid together",
	sceneDescription: "Evening raid chat",
	perspective: "First-person",
	emotionalTone: "excited",
	emotions: { warmth: 0.7 },
	emotionalIntensity: 0.6,
	internalResponse: "Felt proud of the team",
	interpretedMeaning: "Shared camaraderie",
	relationshipImpact: {
		trustShift: 0.05,
		attachmentShift: 0.04,
		familiarityShift: 0.05,
	},
	topics: ["raid"],
	peopleInvolved: ["Alice"],
	significance: 0.6,
	recallStrength: 0.5,
	associatedMemories: [],
	narrativeTags: ["raid"],
	uncertainty: 0.2,
	retrievalMetadata: {
		semanticWeight: 0.5,
		emotionalWeight: 0.6,
		narrativeWeight: 0.5,
		relationshipWeight: 0.5,
	},
	user_id: "user_1",
	createdAt: NOW - 3 * DAY_MS,
	updatedAt: NOW - 3 * DAY_MS,
	times_recalled: 0,
	vector_embed_id: "epi_1",
	...overrides,
});

const makeReflection = (
	overrides: Partial<StoredReflectionMemory> = {},
): StoredReflectionMemory => ({
	triggerEvent: "Late night discussion",
	reflection: "User opens up when conversations stay calm.",
	selfObservation: "I respond best when I keep things grounded.",
	behavioralAdjustment: "Keep tone steady and patient.",
	emotionalEffect: "warmth",
	confidence: 0.85,
	relatedMemories: [],
	personalityImpact: { warmth: 0.05 },
	user_id: "user_1",
	createdAt: NOW - 2 * DAY_MS,
	updatedAt: NOW - 2 * DAY_MS,
	...overrides,
});

const runTests = async () => {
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
		assert.ok(
			getSemanticScore(base, 0.85) > getSemanticScore(base, 0.55),
			"Higher vector similarity must yield higher semantic score",
		);

		// Higher confidence improves ranking
		assert.ok(
			getSemanticScore(makeSemantic({ confidence: 0.95 }), 0.7) >
				getSemanticScore(makeSemantic({ confidence: 0.45 }), 0.7),
			"Higher confidence must improve semantic score",
		);

		// Higher stability improves ranking
		assert.ok(
			getSemanticScore(makeSemantic({ stability: 0.95 }), 0.7) >
				getSemanticScore(makeSemantic({ stability: 0.35 }), 0.7),
			"Higher stability must improve semantic score",
		);

		// Source preference follows MEM-003: repeated_pattern > direct_statement > inference
		const sRepeated = getSemanticScore(
			makeSemantic({ source: "repeated_pattern" }),
			0.7,
		);
		const sDirect = getSemanticScore(
			makeSemantic({ source: "direct_statement" }),
			0.7,
		);
		const sInference = getSemanticScore(
			makeSemantic({ source: "inference" }),
			0.7,
		);
		const sUnknown = getSemanticScore(
			makeSemantic({ source: "unknown_src" as any }),
			0.7,
		);
		assert.ok(
			sRepeated > sDirect && sDirect > sInference,
			"Source hierarchy must follow repeated_pattern > direct_statement > inference",
		);
		assert.strictEqual(
			sUnknown,
			sInference,
			"Unknown source must safely receive no extra source bonus",
		);

		// Source preference remains subtle relative to vector relevance
		const relevantInference = getSemanticScore(
			makeSemantic({
				source: "inference",
				confidence: 0.7,
				stability: 0.7,
				significance: 0.5,
			}),
			0.85,
		);
		const lessRelevantRepeated = getSemanticScore(
			makeSemantic({
				source: "repeated_pattern",
				confidence: 0.7,
				stability: 0.7,
				significance: 0.5,
			}),
			0.6,
		);
		assert.ok(
			relevantInference > lessRelevantRepeated,
			"Subtle source bonus must not let a much less relevant memory outrank a substantially more relevant one",
		);

		// Relevant direct fact beats weakly relevant emotional inference (audit scenario)
		const directFact = getSemanticScore(
			makeSemantic({
				source: "direct_statement",
				confidence: 0.95,
				stability: 0.85,
				significance: 0.4,
				emotionalIntensity: 0.1,
			}),
			0.8,
		);
		const emotionalInference = getSemanticScore(
			makeSemantic({
				source: "inference",
				confidence: 0.55,
				stability: 0.5,
				significance: 0.85,
				emotionalIntensity: 0.95,
			}),
			0.25,
		);
		assert.ok(
			directFact > emotionalInference,
			"Relevant high-confidence direct fact must outrank weakly relevant emotional inference",
		);

		// Emotional intensity does NOT influence semantic scoring
		assert.strictEqual(
			getSemanticScore(makeSemantic({ emotionalIntensity: 0.0 }), 0.7),
			getSemanticScore(makeSemantic({ emotionalIntensity: 1.0 }), 0.7),
			"Emotional intensity must have zero impact on semantic scoring",
		);

		// Invalid, missing, and non-finite inputs stay finite and within [0, 1]
		const badSemantic = makeSemantic({
			confidence: NaN,
			stability: Infinity,
			significance: -2,
			source: undefined as any,
		});
		const safeBadScore = getSemanticScore(badSemantic, NaN);
		assert.ok(Number.isFinite(safeBadScore) && safeBadScore === 0);

		const overOneScore = getSemanticScore(
			makeSemantic({
				confidence: 5,
				stability: 2,
				significance: 3,
				source: "repeated_pattern",
			}),
			2.5,
		);
		assert.ok(
			Number.isFinite(overOneScore) && overOneScore >= 0 && overOneScore <= 1,
			"Clamped semantic score must never exceed 1",
		);

		// Missing confidence/stability must not artificially boost a memory
		const missingFieldsScore = getSemanticScore(
			makeSemantic({
				confidence: undefined as any,
				stability: undefined as any,
			}),
			0.7,
		);
		assert.ok(
			missingFieldsScore < getSemanticScore(makeSemantic({ confidence: 0.5, stability: 0.5 }), 0.7),
			"Missing confidence/stability must use conservative defaults",
		);
		console.log("✓ Semantic scoring tests passed.");
	}

	// ============================================================
	// 2. Episodic Scoring Tests
	// ============================================================
	{
		const baseEpi = makeEpisodic();

		// Vector relevance improves ranking
		assert.ok(
			getEpisodicScore(baseEpi, 0.85, NOW) > getEpisodicScore(baseEpi, 0.45, NOW),
			"Higher vector similarity must improve episodic score",
		);

		// Significance, emotional intensity, and recall strength contribute
		assert.ok(
			getEpisodicScore(makeEpisodic({ significance: 0.9 }), 0.7, NOW) >
				getEpisodicScore(makeEpisodic({ significance: 0.2 }), 0.7, NOW),
		);
		assert.ok(
			getEpisodicScore(makeEpisodic({ emotionalIntensity: 0.9 }), 0.7, NOW) >
				getEpisodicScore(makeEpisodic({ emotionalIntensity: 0.1 }), 0.7, NOW),
		);
		assert.ok(
			getEpisodicScore(makeEpisodic({ recallStrength: 0.9 }), 0.7, NOW) >
				getEpisodicScore(makeEpisodic({ recallStrength: 0.1 }), 0.7, NOW),
		);

		// Higher uncertainty reduces the score
		assert.ok(
			getEpisodicScore(makeEpisodic({ uncertainty: 0.1 }), 0.7, NOW) >
				getEpisodicScore(makeEpisodic({ uncertainty: 0.9 }), 0.7, NOW),
			"Higher uncertainty must reduce episodic score",
		);

		// Recent episodes receive mild preference over older ones
		const recentScore = getEpisodicScore(
			makeEpisodic({ createdAt: NOW - 1 * DAY_MS }),
			0.7,
			NOW,
		);
		const oldScore = getEpisodicScore(
			makeEpisodic({ createdAt: NOW - 180 * DAY_MS }),
			0.7,
			NOW,
		);
		assert.ok(
			recentScore > oldScore && recentScore - oldScore < 0.08,
			"Recent episodes should get a mild, bounded preference",
		);

		// Old relevant episodes remain retrievable and outrank less relevant brand-new episodes
		const oldRelevant = getEpisodicScore(
			makeEpisodic({ createdAt: NOW - 365 * DAY_MS }),
			0.85,
			NOW,
		);
		const newWeak = getEpisodicScore(
			makeEpisodic({ createdAt: NOW - 1000 }),
			0.55,
			NOW,
		);
		assert.ok(
			oldRelevant > newWeak,
			"Relevant 1-year-old episode must still outrank less relevant recent episode",
		);

		// Invalid/missing dates & numeric fields handled safely and deterministically
		const badEpi = makeEpisodic({
			significance: NaN,
			emotionalIntensity: Infinity,
			recallStrength: -1,
			uncertainty: undefined as any,
			createdAt: NaN,
		});
		const safeEpiScore = getEpisodicScore(badEpi, 0.5, NOW);
		assert.ok(
			Number.isFinite(safeEpiScore) && safeEpiScore >= 0 && safeEpiScore <= 1,
			"Invalid episodic fields must produce a safe normalized score",
		);
		assert.strictEqual(
			getEpisodicScore(baseEpi, 0.7, NOW),
			getEpisodicScore(baseEpi, 0.7, NOW),
			"Episodic score must be deterministic for fixed memory and evaluation time",
		);
		console.log("✓ Episodic scoring tests passed.");
	}

	// ============================================================
	// 3. Formatting & Reflection Confidence Tests
	// ============================================================
	{
		// High-confidence direct & repeated semantic memories remain clean
		assert.strictEqual(
			formatSemanticMemoryEntry(
				makeSemantic({
					source: "direct_statement",
					confidence: 0.9,
					statement: "User mains halberd.",
				}),
			),
			"User mains halberd.",
		);
		assert.strictEqual(
			formatSemanticMemoryEntry(
				makeSemantic({
					source: "repeated_pattern",
					confidence: 0.8,
					statement: "User plays late at night.",
				}),
			),
			"User plays late at night.",
		);

		// High-confidence inference is visibly qualified as Inferred
		assert.strictEqual(
			formatSemanticMemoryEntry(
				makeSemantic({
					source: "inference",
					confidence: 0.8,
					statement: "User enjoys lore discussions.",
				}),
			),
			"[Inferred] User enjoys lore discussions.",
		);

		// Low-confidence inference is visibly qualified as Inferred + Tentative
		assert.strictEqual(
			formatSemanticMemoryEntry(
				makeSemantic({
					source: "inference",
					confidence: 0.5,
					statement: "User might prefer solo bosses.",
				}),
			),
			"[Inferred, Tentative] User might prefer solo bosses.",
		);

		// Low-confidence direct statement is visibly qualified as Tentative
		assert.strictEqual(
			formatSemanticMemoryEntry(
				makeSemantic({
					source: "direct_statement",
					confidence: 0.55,
					statement: "User may switch to bow.",
				}),
			),
			"[Tentative] User may switch to bow.",
		);

		// Reflections: confidence influences selection, low-confidence is qualified, capped at 3
		const reflections: StoredReflectionMemory[] = [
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

		const formattedReflections = selectAndFormatReflections(reflections, NOW);
		const bulletLines = formattedReflections
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => l.startsWith("- "));
		assert.strictEqual(bulletLines.length, 3, "Reflection output must stay capped at 3");
		assert.ok(
			!formattedReflections.includes("Very uncertain newest guess."),
			"Three strong recent reflections should rank above a 0.2-confidence reflection",
		);

		// When only low-confidence reflections exist, they are NOT hard-discarded, but visibly qualified
		const onlyLowConf = selectAndFormatReflections(
			[
				makeReflection({
					selfObservation: "User might appreciate quieter replies.",
					confidence: 0.4,
					updatedAt: NOW - 1000,
				}),
			],
			NOW,
		);
		assert.ok(
			onlyLowConf.includes("- [Tentative] User might appreciate quieter replies."),
			"Low-confidence reflection must be preserved and qualified as [Tentative]",
		);
		console.log("✓ Semantic & reflective formatting tests passed.");
	}

	// ============================================================
	// 4. Top-5 Cap & Deterministic Tie-Breaking Tests
	// ============================================================
	{
		const sevenSemantics = Array.from({ length: 7 }, (_, i) =>
			makeSemantic({
				vector_embed_id: `sem_${i + 1}`,
				statement: `Fact ${i + 1}`,
				createdAt: NOW - (i + 1) * 1000,
			}),
		);
		const semScores = new Map(
			sevenSemantics.map((m) => [m.vector_embed_id!, 0.7]),
		);

		const top5A = getRelevantSemanticMemories(sevenSemantics, semScores);
		const top5B = getRelevantSemanticMemories(
			[...sevenSemantics].reverse(),
			semScores,
		);
		assert.strictEqual(top5A.length, 5, "Semantic retrieval must stay capped at 5");
		assert.deepStrictEqual(
			top5A.map((m) => m.vector_embed_id),
			top5B.map((m) => m.vector_embed_id),
			"Equal-score semantic tie-breaking must be deterministic regardless of input order",
		);

		const sevenEpisodics = Array.from({ length: 7 }, (_, i) =>
			makeEpisodic({
				vector_embed_id: `epi_${i + 1}`,
				summary: `Episode ${i + 1}`,
				createdAt: NOW - 5 * DAY_MS,
			}),
		);
		const epiScores = new Map(
			sevenEpisodics.map((m) => [m.vector_embed_id!, 0.7]),
		);

		const top5EpiA = getRelevantEpisodicMemories(sevenEpisodics, epiScores, NOW);
		const top5EpiB = getRelevantEpisodicMemories(
			[...sevenEpisodics].reverse(),
			epiScores,
			NOW,
		);
		assert.strictEqual(top5EpiA.length, 5, "Episodic retrieval must stay capped at 5");
		assert.deepStrictEqual(
			top5EpiA.map((m) => m.vector_embed_id),
			top5EpiB.map((m) => m.vector_embed_id),
			"Equal-score episodic tie-breaking must be deterministic regardless of input order",
		);
		console.log("✓ Top-5 caps and deterministic tie-breaking tests passed.");
	}

	// ============================================================
	// 5. MongoDB Hydration User Isolation & End-to-End Compatibility
	// ============================================================
	const origEmbedContent = genAI.models.embedContent;
	const origQdrantSearch = qdrant.search;
	const origEpiFind = EpisodicMemoryModel.find;
	const origSemFind = SemanticMemoryModel.find;
	const origRelFindOne = RelationshipStateModel.findOne;
	const origRefFind = ReflectiveMemoryModel.find;

	try {
		const targetUserId = "user_isolation_42";
		let capturedEpiFilter: any = null;
		let capturedSemFilter: any = null;
		const capturedQdrantFilters: Array<{ collection: string; filter: any }> = [];

		(genAI.models as any).embedContent = async () => ({
			embeddings: [{ values: new Array(768).fill(0.1) }],
		});
		(qdrant as any).search = async (collection: string, opts: any) => {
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
		};

		(EpisodicMemoryModel as any).find = (filter: any) => {
			capturedEpiFilter = filter;
			return {
				lean: async () => [
					makeEpisodic({
						user_id: targetUserId,
						vector_embed_id: "vec_epi_1",
						summary: "Cleared guild raid together",
						emotionalTone: "joyful",
					}),
				],
			};
		};
		(SemanticMemoryModel as any).find = (filter: any) => {
			capturedSemFilter = filter;
			return {
				lean: async () => [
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
				],
			};
		};
		(RelationshipStateModel as any).findOne = () => ({
			lean: async () => ({
				overallImpression: "Warm guildmate",
				perceivedTraits: ["friendly"],
				communicationPatterns: ["casual"],
				recurringDynamics: ["banter"],
				insideJokes: [],
			}),
		});
		(ReflectiveMemoryModel as any).find = () => ({
			sort: () => ({
				limit: () => ({
					lean: async () => [
						makeReflection({
							user_id: targetUserId,
							confidence: 0.45,
							selfObservation: "User may like shorter replies.",
						}),
					],
				}),
			}),
		});

		const context = await retriveRelatedMemories(
			"what weapon do I use?",
			targetUserId,
		);

		assert.deepStrictEqual(
			capturedEpiFilter,
			{ user_id: targetUserId, vector_embed_id: { $in: ["vec_epi_1"] } },
			"Episodic MongoDB hydration must include user_id predicate",
		);
		assert.deepStrictEqual(
			capturedSemFilter,
			{
				user_id: targetUserId,
				isActive: { $ne: false },
				vector_embed_id: { $in: ["vec_sem_1", "vec_sem_2"] },
			},
			"Semantic MongoDB hydration must include user_id and active predicate",
		);
		assert.strictEqual(capturedQdrantFilters.length, 2);
		for (const qf of capturedQdrantFilters) {
			assert.deepStrictEqual(qf.filter, {
				must: [{ key: "userID", match: { value: targetUserId } }],
			});
		}

		assert.ok(context.includes("## Relevant Experiences"));
		assert.ok(context.includes("Cleared guild raid together (joyful)"));
		assert.ok(context.includes("## Known Truths"));
		assert.ok(context.includes("User mains halberd."));
		assert.ok(
			context.includes("[Inferred, Tentative] User might enjoy solo farming."),
		);
		assert.ok(context.includes("## Relationship Context"));
		assert.ok(context.includes("## Personal Reflections"));
		assert.ok(
			context.includes("- [Tentative] User may like shorter replies."),
		);
		console.log("✓ User isolation and end-to-end retrieval compatibility tests passed.");
	} finally {
		(genAI.models as any).embedContent = origEmbedContent;
		(qdrant as any).search = origQdrantSearch;
		(EpisodicMemoryModel as any).find = origEpiFind;
		(SemanticMemoryModel as any).find = origSemFind;
		(RelationshipStateModel as any).findOne = origRelFindOne;
		(ReflectiveMemoryModel as any).find = origRefFind;
	}

	console.log("\nAll MEM-004 Confidence-Aware Retrieval Tests Passed Successfully!");
};

runTests().catch((err) => {
	console.error("MEM-004 retrieval tests failed:", err);
	process.exit(1);
});
