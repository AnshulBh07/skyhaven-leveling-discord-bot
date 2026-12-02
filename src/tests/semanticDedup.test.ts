import assert from "assert";
import {
	SemanticMemory,
	StoredSemanticMemory,
} from "../cognition/utils/memoryArchitectureTypes";
import {
	computeReinforcedMemoryUpdate,
	findContradictedSemanticCandidates,
	findDuplicateSemanticCandidate,
	INFERENCE_MAX_CONFIDENCE,
	MAX_SEMANTIC_ENTITIES,
	MAX_SEMANTIC_TOPICS,
	MISSING_INTERACTION_ID_COOLDOWN_MS,
	normalizeSemanticStatement,
	SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD,
} from "../cognition/utils/semanticMemoryDeduplication";
import { generateEmbedding } from "../cognition/vector/generateEmbedding";
import { qdrant } from "../cognition/vector/qdrant";
import { retriveRelatedMemories } from "../cognition/vector/retrieveMemories";
import { persistValidatedSemanticMemory } from "../cognition/vector/runCognition";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../models/cognition/semanticMemorySchema";
import { generateSeraphinaRankUpMessage } from "../utils/LLMUtils/generateSeraphinaRankUpMessage";
import { aiModel, genAI } from "../utils/LLMUtils/seraphinaPrompt";

const NOW = 1_760_000_000_000;
const HOUR_MS = 60 * 60 * 1000;

const makeIncoming = (
	overrides: Partial<SemanticMemory> = {},
): SemanticMemory => ({
	memoryVersion: 1,
	source: "direct_statement",
	category: "preference",
	statement: "I prefer bow builds.",
	confidence: 0.85,
	stability: 0.75,
	significance: 0.55,
	topics: ["toram", "builds"],
	relatedEntities: ["bow"],
	emotionalIntensity: 0.15,
	recallStrength: 0.5,
	...overrides,
});

const makeStored = (
	overrides: Partial<StoredSemanticMemory> = {},
): StoredSemanticMemory => ({
	_id: "doc_1",
	...makeIncoming(),
	user_id: "user_a",
	createdAt: NOW - 24 * HOUR_MS,
	updatedAt: NOW - 24 * HOUR_MS,
	times_recalled: 0,
	vector_embed_id: "vec_1",
	reinforcementCount: 1,
	lastReinforcedAt: NOW - 24 * HOUR_MS,
	isActive: true,
	processedInteractionIds: ["int_init"],
	...overrides,
});

const runTests = async () => {
	console.log("Starting MEM-005 Semantic Deduplication & Reinforcement Tests...\n");

	// ============================================================
	// 1. Normalization & Deduplication Tests
	// ============================================================
	{
		// Exact, capitalization, whitespace, and punctuation differences
		assert.strictEqual(
			normalizeSemanticStatement("  The User Lives in Delhi!!  "),
			normalizeSemanticStatement("the   user lives in delhi."),
		);
		// Meaningful negations and numbers are preserved
		assert.notStrictEqual(
			normalizeSemanticStatement("The user likes bow builds."),
			normalizeSemanticStatement("The user does not like bow builds."),
		);
		assert.notStrictEqual(
			normalizeSemanticStatement("The user is 24 years old."),
			normalizeSemanticStatement("The user is 25 years old."),
		);

		const existingBow = makeStored({
			_id: "doc_bow",
			vector_embed_id: "vec_bow",
			statement: "I prefer bow builds.",
			category: "preference",
			relatedEntities: ["bow"],
		});

		// Exact normalized match
		const exactMatch = findDuplicateSemanticCandidate(
			makeIncoming({ statement: "  i   PREFER bow builds!! " }),
			[existingBow],
			new Map(),
			"user_a",
		);
		assert.ok(exactMatch, "Exact normalized duplicate must match");
		assert.strictEqual(exactMatch!.matchType, "exact_normalized");
		assert.strictEqual(exactMatch!.candidate._id, "doc_bow");

		// Safe paraphrase match above threshold
		const paraphraseMatch = findDuplicateSemanticCandidate(
			makeIncoming({
				statement: "I like using bow builds.",
				relatedEntities: ["bow"],
			}),
			[existingBow],
			new Map([["vec_bow", SEMANTIC_DUPLICATE_SIMILARITY_THRESHOLD + 0.03]]),
			"user_a",
		);
		assert.ok(paraphraseMatch, "Safe paraphrase above threshold must match");
		assert.strictEqual(paraphraseMatch!.matchType, "semantic_similarity");
		assert.strictEqual(paraphraseMatch!.candidate._id, "doc_bow");

		// Similar but unrelated facts must NOT merge
		const katanaIncoming = makeIncoming({
			statement: "I prefer katana builds.",
			relatedEntities: ["katana"],
		});
		assert.strictEqual(
			findDuplicateSemanticCandidate(
				katanaIncoming,
				[existingBow],
				new Map([["vec_bow", 0.92]]),
				"user_a",
			),
			null,
			"Different weapon builds with disjoint entities must not merge",
		);

		const existingPizza = makeStored({
			_id: "doc_pizza",
			vector_embed_id: "vec_pizza",
			statement: "The user likes pizza.",
			relatedEntities: [],
		});
		assert.strictEqual(
			findDuplicateSemanticCandidate(
				makeIncoming({ statement: "The user likes ramen.", relatedEntities: [] }),
				[existingPizza],
				new Map([["vec_pizza", 0.91]]),
				"user_a",
			),
			null,
			"Similar-structure unrelated facts must not merge",
		);

		// Negation / polarity difference must NOT merge as duplicate
		assert.strictEqual(
			findDuplicateSemanticCandidate(
				makeIncoming({ statement: "I no longer prefer bow builds." }),
				[existingBow],
				new Map([["vec_bow", 0.94]]),
				"user_a",
			),
			null,
			"Opposite polarity statements must not merge as duplicates",
		);

		// Category mismatch must NOT merge
		assert.strictEqual(
			findDuplicateSemanticCandidate(
				makeIncoming({
					category: "project",
					statement: "I prefer bow builds.",
				}),
				[existingBow],
				new Map([["vec_bow", 0.98]]),
				"user_a",
			),
			null,
			"Incompatible categories must not merge",
		);

		// Cross-user isolation in duplicate finder
		assert.strictEqual(
			findDuplicateSemanticCandidate(
				makeIncoming({ statement: "I prefer bow builds." }),
				[existingBow],
				new Map([["vec_bow", 0.99]]),
				"user_b",
			),
			null,
			"User B must never match User A's semantic memory",
		);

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
		const r1 = computeReinforcedMemoryUpdate(base, incoming, NOW, "int_2");
		assert.strictEqual(r1.skipped, false);
		assert.ok(r1.update);
		assert.strictEqual(r1.update!.source, "direct_statement");
		assert.strictEqual(r1.update!.reinforcementCount, 2);
		assert.ok(r1.update!.confidence > base.confidence);
		assert.ok(r1.update!.confidence <= 1);
		assert.ok(r1.update!.stability > base.stability && r1.update!.stability <= 1);
		assert.ok(
			r1.update!.significance > base.significance &&
				r1.update!.significance <= 1,
		);
		assert.strictEqual(r1.update!.vector_embed_id, "vec_keep_me");
		assert.deepStrictEqual(r1.update!.topics, [
			"toram",
			"Builds",
			"archery",
			"sniper",
		]);
		assert.deepStrictEqual(r1.update!.relatedEntities, ["Bow", "Crossfire"]);

		// 2nd genuine confirmation (count 2 -> 3): promotes to repeated_pattern with diminishing returns
		const afterR1: StoredSemanticMemory = {
			...base,
			...r1.update!,
			processedInteractionIds: ["int_1", "int_2"],
		};
		const r2 = computeReinforcedMemoryUpdate(
			afterR1,
			incoming,
			NOW + HOUR_MS,
			"int_3",
		);
		assert.strictEqual(r2.skipped, false);
		assert.strictEqual(r2.update!.source, "repeated_pattern");
		assert.strictEqual(r2.update!.reinforcementCount, 3);

		const delta1 = r1.update!.confidence - base.confidence;
		const delta2 = r2.update!.confidence - afterR1.confidence;
		assert.ok(
			delta2 > 0 && delta2 < delta1,
			`Expected diminishing returns: delta2 (${delta2}) < delta1 (${delta1})`,
		);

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
			const infStep = computeReinforcedMemoryUpdate(
				infDoc,
				infIncoming,
				NOW + i * HOUR_MS,
				`inf_${i}`,
			);
			assert.strictEqual(infStep.skipped, false);
			assert.strictEqual(
				infStep.update!.source,
				"inference",
				"Inference repetition must never promote source",
			);
			assert.ok(
				infStep.update!.confidence <= INFERENCE_MAX_CONFIDENCE &&
					infStep.update!.confidence < 0.7,
				`Inference confidence (${infStep.update!.confidence}) must stay < 0.7`,
			);
			infDoc = {
				...infDoc,
				...infStep.update!,
				processedInteractionIds: [
					...(infDoc.processedInteractionIds || []),
					`inf_${i}`,
				],
			};
		}

		// Inference + genuine direct confirmation upgrades to direct_statement
		const promotedFromInf = computeReinforcedMemoryUpdate(
			infDoc,
			makeIncoming({
				source: "direct_statement",
				statement: "The user explicitly prefers bow builds.",
				confidence: 0.88,
			}),
			NOW + 10 * HOUR_MS,
			"direct_confirm_1",
		);
		assert.strictEqual(promotedFromInf.skipped, false);
		assert.strictEqual(promotedFromInf.update!.source, "direct_statement");
		assert.ok(promotedFromInf.update!.confidence >= 0.88);
		assert.strictEqual(
			promotedFromInf.update!.statement,
			"The user explicitly prefers bow builds.",
		);

		// Unknown source is handled conservatively and never promoted
		const unknownDoc = makeStored({
			source: "rumor" as any,
			confidence: 0.4,
			stability: 0.4,
			significance: 0.4,
			processedInteractionIds: ["u_1"],
		});
		const unknownStep = computeReinforcedMemoryUpdate(
			unknownDoc,
			makeIncoming({ source: "direct_statement", confidence: 0.9 }),
			NOW,
			"u_2",
		);
		assert.strictEqual(unknownStep.skipped, false);
		assert.strictEqual(unknownStep.update!.source, "rumor" as any);
		assert.strictEqual(unknownStep.update!.confidence, 0.4);

		// Bounded topic & entity array lengths
		const manyItems = Array.from({ length: 30 }, (_, idx) => `item_${idx}`);
		const boundedStep = computeReinforcedMemoryUpdate(
			base,
			makeIncoming({ topics: manyItems, relatedEntities: manyItems }),
			NOW,
			"int_bounds",
		);
		assert.ok(boundedStep.update!.topics.length <= MAX_SEMANTIC_TOPICS);
		assert.ok(
			boundedStep.update!.relatedEntities.length <= MAX_SEMANTIC_ENTITIES,
		);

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
		const dupIdPlan = computeReinforcedMemoryUpdate(
			doc,
			makeIncoming(),
			NOW + 12 * HOUR_MS,
			"int_2",
		);
		assert.strictEqual(dupIdPlan.skipped, true);
		assert.strictEqual(dupIdPlan.reason, "duplicate_interaction_id");
		assert.strictEqual(dupIdPlan.update, null);

		// Different genuine interaction ID -> allowed even 1 second later
		const newIdPlan = computeReinforcedMemoryUpdate(
			doc,
			makeIncoming(),
			NOW,
			"int_3",
		);
		assert.strictEqual(newIdPlan.skipped, false);
		assert.strictEqual(newIdPlan.update!.reinforcementCount, 3);
		assert.strictEqual(newIdPlan.update!.source, "repeated_pattern");

		// Missing interaction ID within fallback cooldown -> skipped conservatively
		const missingWithinWindow = computeReinforcedMemoryUpdate(
			doc,
			makeIncoming(),
			NOW,
			undefined,
		);
		assert.strictEqual(missingWithinWindow.skipped, true);
		assert.strictEqual(
			missingWithinWindow.reason,
			"missing_interaction_id_within_cooldown",
		);

		// Missing interaction ID outside cooldown -> never promotes to repeated_pattern
		const missingAfterWindow = computeReinforcedMemoryUpdate(
			doc,
			makeIncoming(),
			NOW + MISSING_INTERACTION_ID_COOLDOWN_MS + 1000,
			undefined,
		);
		assert.strictEqual(missingAfterWindow.skipped, false);
		assert.strictEqual(
			missingAfterWindow.update!.source,
			"direct_statement",
			"Missing interaction ID must never trigger repeated_pattern promotion",
		);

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
		const delhiContradicted = findContradictedSemanticCandidates(
			movedMumbai,
			[livesDelhi],
			new Map([["vec_delhi", 0.78]]),
			"user_a",
		);
		assert.strictEqual(delhiContradicted.length, 1);
		assert.strictEqual(delhiContradicted[0]._id, "doc_delhi");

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
		const bowReversal = findContradictedSemanticCandidates(
			noLongerBow,
			[prefersBow],
			new Map([["vec_pref_bow", 0.88]]),
			"user_a",
		);
		assert.strictEqual(bowReversal.length, 1);
		assert.strictEqual(bowReversal[0]._id, "doc_pref_bow");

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
		const weaponSwitch = findContradictedSemanticCandidates(
			switchedKatana,
			[mainsHalberd],
			new Map([["vec_halberd", 0.74]]),
			"user_a",
		);
		assert.strictEqual(weaponSwitch.length, 1);
		assert.strictEqual(weaponSwitch[0]._id, "doc_halberd");

		// Ambiguous / tentative statement must leave existing active
		const thinkingMumbai = makeIncoming({
			category: "life_event",
			statement: "The user is thinking about moving to Mumbai.",
			source: "direct_statement",
			confidence: 0.85,
		});
		assert.strictEqual(
			findContradictedSemanticCandidates(
				thinkingMumbai,
				[livesDelhi],
				new Map([["vec_delhi", 0.82]]),
				"user_a",
			).length,
			0,
			"Ambiguous tentative statement must not supersede",
		);

		// Inference must NEVER supersede a confirmed direct statement
		assert.strictEqual(
			findContradictedSemanticCandidates(
				{ ...movedMumbai, source: "inference", confidence: 0.9 },
				[livesDelhi],
				new Map([["vec_delhi", 0.9]]),
				"user_a",
			).length,
			0,
			"Inference must never supersede established fact",
		);

		// Low-confidence claim (< 0.7) must NEVER supersede established fact
		assert.strictEqual(
			findContradictedSemanticCandidates(
				{ ...movedMumbai, source: "direct_statement", confidence: 0.65 },
				[livesDelhi],
				new Map([["vec_delhi", 0.9]]),
				"user_a",
			).length,
			0,
			"Low-confidence claim must never supersede established fact",
		);

		// Unrelated memories in the same category must remain active
		const likesCoffee = makeStored({
			_id: "doc_coffee",
			vector_embed_id: "vec_coffee",
			category: "preference",
			statement: "The user likes coffee.",
			relatedEntities: ["coffee"],
		});
		assert.strictEqual(
			findContradictedSemanticCandidates(
				makeIncoming({
					category: "preference",
					statement: "The user likes tea.",
					confidence: 0.9,
					relatedEntities: ["tea"],
				}),
				[likesCoffee],
				new Map([["vec_coffee", 0.85]]),
				"user_a",
			).length,
			0,
			"Unrelated same-category memories must remain active",
		);

		// Cross-user isolation in contradiction finder
		assert.strictEqual(
			findContradictedSemanticCandidates(
				movedMumbai,
				[livesDelhi],
				new Map([["vec_delhi", 0.92]]),
				"user_b",
			).length,
			0,
			"User B must never supersede User A's memory",
		);

		console.log("✓ Contradiction detection and safeguard tests passed.");
	}

	// ============================================================
	// 5. End-to-End Persistence, User Isolation, & Mongo/Qdrant Consistency
	// ============================================================
	const origEmbedContent = genAI.models.embedContent;
	const origQdrantSearch = qdrant.search;
	const origQdrantUpsert = qdrant.upsert;
	const origQdrantDelete = qdrant.delete;
	const origSemFindOne = SemanticMemoryModel.findOne;
	const origSemFind = SemanticMemoryModel.find;
	const origSemCreate = SemanticMemoryModel.create;
	const origSemFindOneAndUpdate = SemanticMemoryModel.findOneAndUpdate;
	const origEpiFind = EpisodicMemoryModel.find;
	const origRelFindOne = RelationshipStateModel.findOne;
	const origRefFind = ReflectiveMemoryModel.find;

	try {
		(genAI.models as any).embedContent = async () => ({
			embeddings: [{ values: new Array(768).fill(0.2) }],
		});

		// 5A. Retry idempotency & reinforcement without creating duplicate vectors
		{
			const store: StoredSemanticMemory[] = [];
			const qdrantPoints = new Map<string, { userID: string; type: string }>();
			let upsertCalls = 0;
			const capturedSearchFilters: any[] = [];
			const capturedUpdateFilters: any[] = [];

			(qdrant as any).search = async (_col: string, opts: any) => {
				capturedSearchFilters.push(opts.filter);
				const targetUser = opts.filter?.must?.[0]?.match?.value;
				return store
					.filter((d) => d.user_id === targetUser && d.isActive !== false)
					.map((d) => ({
						id: d.vector_embed_id!,
						score: 0.95,
						payload: { userID: d.user_id, type: "semantic" },
					}));
			};
			(qdrant as any).upsert = async (_col: string, body: any) => {
				upsertCalls++;
				for (const pt of body.points) {
					qdrantPoints.set(pt.id, pt.payload);
				}
			};
			(qdrant as any).delete = async (_col: string, body: any) => {
				for (const id of body.points) {
					qdrantPoints.delete(id);
				}
			};
			(SemanticMemoryModel as any).findOne = (filter: any) => ({
				lean: async () =>
					store.find(
						(d) =>
							d.user_id === filter.user_id &&
							d.isActive !== false &&
							Array.isArray(d.processedInteractionIds) &&
							d.processedInteractionIds.includes(filter.processedInteractionIds),
					) || null,
			});
			(SemanticMemoryModel as any).find = (filter: any) => ({
				lean: async () =>
					store.filter(
						(d) => d.user_id === filter.user_id && d.isActive !== false,
					),
			});
			(SemanticMemoryModel as any).create = async (doc: any) => {
				const created: StoredSemanticMemory = {
					_id: `doc_${store.length + 1}`,
					...doc,
				};
				store.push(created);
				return created;
			};
			(SemanticMemoryModel as any).findOneAndUpdate = async (
				filter: any,
				update: any,
			) => {
				capturedUpdateFilters.push(filter);
				const target = store.find(
					(d) =>
						d._id === filter._id &&
						d.user_id === filter.user_id &&
						d.isActive !== false &&
						(!filter.processedInteractionIds?.$ne ||
							!(d.processedInteractionIds || []).includes(
								filter.processedInteractionIds.$ne,
							)),
				);
				if (!target) return null;
				if (update.$set) Object.assign(target, update.$set);
				if (update.$inc?.reinforcementCount) {
					target.reinforcementCount =
						(target.reinforcementCount || 0) + update.$inc.reinforcementCount;
				}
				if (update.$push?.processedInteractionIds?.$each) {
					target.processedInteractionIds = [
						...(target.processedInteractionIds || []),
						...update.$push.processedInteractionIds.$each,
					];
				}
				return target;
			};

			const fact = makeIncoming({
				statement: "I prefer bow builds.",
				topics: ["toram"],
				relatedEntities: ["bow"],
			});

			// Initial creation
			const res1 = await persistValidatedSemanticMemory(
				fact,
				"user_a",
				"job_1",
				NOW,
			);
			assert.strictEqual(res1.action, "created");
			assert.strictEqual(store.length, 1);
			assert.strictEqual(qdrantPoints.size, 1);
			assert.strictEqual(upsertCalls, 1);

			// Exact retry with same job_1 -> skipped, no duplicate doc or vector
			const retry1 = await persistValidatedSemanticMemory(
				fact,
				"user_a",
				"job_1",
				NOW + 1000,
			);
			assert.strictEqual(retry1.action, "skipped");
			assert.strictEqual(retry1.reason, "duplicate_interaction_id");
			assert.strictEqual(store.length, 1);
			assert.strictEqual(store[0].reinforcementCount, 1);
			assert.strictEqual(qdrantPoints.size, 1);
			assert.strictEqual(upsertCalls, 1);

			// Distinct interaction job_2 -> reinforces without creating a second vector
			const res2 = await persistValidatedSemanticMemory(
				fact,
				"user_a",
				"job_2",
				NOW + HOUR_MS,
			);
			assert.strictEqual(res2.action, "reinforced");
			assert.strictEqual(store.length, 1);
			assert.strictEqual(store[0].reinforcementCount, 2);
			assert.strictEqual(res2.vectorId, res1.vectorId);
			assert.strictEqual(qdrantPoints.size, 1);
			assert.strictEqual(
				upsertCalls,
				1,
				"Ordinary reinforcement with unchanged metadata must not create or rewrite vector",
			);

			// Atomic update filter included user_id and interaction idempotency guard
			assert.strictEqual(capturedUpdateFilters[0].user_id, "user_a");
			assert.deepStrictEqual(
				capturedUpdateFilters[0].processedInteractionIds,
				{ $ne: "job_2" },
			);

			// Retry of job_2 -> skipped, count stays 2
			const retry2 = await persistValidatedSemanticMemory(
				fact,
				"user_a",
				"job_2",
				NOW + 2 * HOUR_MS,
			);
			assert.strictEqual(retry2.action, "skipped");
			assert.strictEqual(store[0].reinforcementCount, 2);

			// User B saves the same fact -> creates separate record, never reinforces User A
			const userBRes = await persistValidatedSemanticMemory(
				fact,
				"user_b",
				"job_b1",
				NOW + 2 * HOUR_MS,
			);
			assert.strictEqual(userBRes.action, "created");
			assert.strictEqual(store.length, 2);
			assert.strictEqual(store[0].user_id, "user_a");
			assert.strictEqual(store[0].reinforcementCount, 2);
			assert.strictEqual(store[1].user_id, "user_b");
			assert.strictEqual(store[1].reinforcementCount, 1);
			assert.ok(
				capturedSearchFilters.every(
					(f) => f?.must?.[0]?.key === "userID" && Boolean(f.must[0].match.value),
				),
				"Every Qdrant search must enforce userID filter",
			);

			console.log("✓ End-to-end idempotency, reinforcement, and user isolation tests passed.");
		}

		// 5B. Superseding deletes old Qdrant vector AFTER MongoDB soft-superseding, and retrieval excludes it
		{
			const store: StoredSemanticMemory[] = [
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
			const deletedVectors: string[] = [];
			const orderLog: string[] = [];

			(qdrant as any).search = async (_col: string, opts: any) => {
				const targetUser = opts.filter?.must?.[0]?.match?.value;
				return store
					.filter((d) => d.user_id === targetUser)
					.map((d) => ({
						id: d.vector_embed_id!,
						score: 0.82,
						payload: { userID: d.user_id, type: "semantic" },
					}));
			};
			(qdrant as any).upsert = async () => {
				orderLog.push("qdrant_upsert");
			};
			(qdrant as any).delete = async (_col: string, body: any) => {
				orderLog.push("qdrant_delete");
				deletedVectors.push(...body.points);
			};
			(SemanticMemoryModel as any).findOne = () => ({ lean: async () => null });
			(SemanticMemoryModel as any).find = (filter: any) => ({
				lean: async () =>
					store.filter((d) => {
						if (d.user_id !== filter.user_id) return false;
						if (filter.isActive?.$ne === false && d.isActive === false) {
							return false;
						}
						if (filter.vector_embed_id?.$in) {
							return filter.vector_embed_id.$in.includes(d.vector_embed_id);
						}
						return true;
					}),
			});
			(SemanticMemoryModel as any).create = async (doc: any) => {
				orderLog.push("mongo_create");
				const created: StoredSemanticMemory = { _id: "doc_mumbai_2", ...doc };
				store.push(created);
				return created;
			};
			(SemanticMemoryModel as any).findOneAndUpdate = async (
				filter: any,
				update: any,
			) => {
				orderLog.push("mongo_supersede");
				const target = store.find(
					(d) =>
						d._id === filter._id &&
						d.user_id === filter.user_id &&
						d.isActive !== false,
				);
				if (!target) return null;
				Object.assign(target, update.$set);
				return target;
			};

			const res = await persistValidatedSemanticMemory(
				makeIncoming({
					category: "life_event",
					statement: "The user moved to Mumbai.",
					source: "direct_statement",
					confidence: 0.9,
					relatedEntities: ["Mumbai"],
				}),
				"user_a",
				"job_mumbai",
				NOW,
			);

			assert.strictEqual(res.action, "created");
			assert.deepStrictEqual(res.supersededIds, ["doc_delhi_1"]);
			assert.deepStrictEqual(deletedVectors, ["vec_delhi_1"]);
			assert.strictEqual(store[0].isActive, false);
			assert.strictEqual(store[0].supersededBy, "doc_mumbai_2");
			assert.deepStrictEqual(orderLog, [
				"qdrant_upsert",
				"mongo_create",
				"mongo_supersede",
				"qdrant_delete",
			]);

			// Verify retrieval excludes superseded Delhi memory and returns Mumbai
			(EpisodicMemoryModel as any).find = () => ({ lean: async () => [] });
			(RelationshipStateModel as any).findOne = () => ({
				lean: async () => null,
			});
			(ReflectiveMemoryModel as any).find = () => ({
				sort: () => ({ limit: () => ({ lean: async () => [] }) }),
			});

			const retrieved = await retriveRelatedMemories(
				"Where does the user live?",
				"user_a",
			);
			assert.ok(retrieved.includes("The user moved to Mumbai."));
			assert.ok(
				!retrieved.includes("The user lives in Delhi."),
				"Superseded memory must be excluded from retrieval",
			);

			console.log("✓ Superseding order, Qdrant cleanup, and retrieval exclusion tests passed.");
		}

		// 5C. Qdrant insert failure prevents MongoDB creation; MongoDB failure rolls back & surfaces rollback error
		{
			let mongoCreateCalled = false;
			let rollbackCalled = false;
			let supersedeCalled = false;

			(qdrant as any).search = async () => [];
			(SemanticMemoryModel as any).findOne = () => ({ lean: async () => null });
			(SemanticMemoryModel as any).find = () => ({ lean: async () => [] });
			(SemanticMemoryModel as any).create = async () => {
				mongoCreateCalled = true;
				return {};
			};
			(qdrant as any).upsert = async () => {
				throw new Error("Qdrant unavailable");
			};

			await assert.rejects(
				() =>
					persistValidatedSemanticMemory(
						makeIncoming(),
						"user_a",
						"job_qfail",
						NOW,
					),
				/Qdrant unavailable/,
			);
			assert.strictEqual(
				mongoCreateCalled,
				false,
				"Qdrant insert failure must prevent MongoDB document creation",
			);

			// MongoDB failure attempts Qdrant rollback (success case)
			(qdrant as any).upsert = async () => {};
			(qdrant as any).delete = async () => {
				rollbackCalled = true;
			};
			(SemanticMemoryModel as any).findOneAndUpdate = async () => {
				supersedeCalled = true;
				return null;
			};
			(SemanticMemoryModel as any).create = async () => {
				throw new Error("Mongo write error");
			};

			await assert.rejects(
				() =>
					persistValidatedSemanticMemory(
						makeIncoming(),
						"user_a",
						"job_mfail_1",
						NOW,
					),
				/Mongo write error/,
			);
			assert.strictEqual(
				rollbackCalled,
				true,
				"MongoDB failure must attempt Qdrant rollback",
			);
			assert.strictEqual(
				supersedeCalled,
				false,
				"Failed new memory persistence must not deactivate existing memories",
			);

			// MongoDB failure + Qdrant rollback failure is explicitly surfaced
			(qdrant as any).delete = async () => {
				throw new Error("Qdrant delete timeout");
			};

			let surfacedErr: any = null;
			try {
				await persistValidatedSemanticMemory(
					makeIncoming(),
					"user_a",
					"job_mfail_2",
					NOW,
				);
			} catch (err) {
				surfacedErr = err;
			}
			assert.ok(surfacedErr, "Rollback failure must throw/surface an error");
			assert.strictEqual(
				surfacedErr.rollbackFailed,
				true,
				"Rollback failure must be explicitly marked on surfaced error",
			);

			console.log("✓ MongoDB / Qdrant failure and rollback surfacing tests passed.");
		}

		// 5D. Offline Gemini model migration verification (zero live API calls)
		{
			assert.strictEqual(
				aiModel,
				"gemini-3.5-flash-lite",
				"Shared Gemini generation model constant must be gemini-3.5-flash-lite",
			);

			const origGenerateContent = genAI.models.generateContent;
			try {
				let capturedRankUpModel = "";
				(genAI.models as any).generateContent = async (req: any) => {
					capturedRankUpModel = req.model;
					return { text: "Mock rank up message" };
				};
				await generateSeraphinaRankUpMessage("serene", "Sky Knight", "user_a");
				assert.strictEqual(
					capturedRankUpModel,
					"gemini-3.5-flash-lite",
					"Rank-up generator must use gemini-3.5-flash-lite",
				);

				let capturedEmbedModel = "";
				let capturedEmbedDim = 0;
				(genAI.models as any).embedContent = async (req: any) => {
					capturedEmbedModel = req.model;
					capturedEmbedDim = req.config?.outputDimensionality;
					return { embeddings: [{ values: new Array(768).fill(0.1) }] };
				};
				const vec = await generateEmbedding("test embedding");
				assert.strictEqual(capturedEmbedModel, "gemini-embedding-001");
				assert.strictEqual(capturedEmbedDim, 768);
				assert.strictEqual(vec.length, 768);
			} finally {
				(genAI.models as any).generateContent = origGenerateContent;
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
			const stalePlan = computeReinforcedMemoryUpdate(
				sharedDoc,
				makeIncoming({ statement: "I prefer bow builds." }),
				NOW - 2 * HOUR_MS,
				"msg:099",
			);
			assert.strictEqual(stalePlan.skipped, true);
			assert.strictEqual(
				stalePlan.reason,
				"stale_observation_older_than_existing",
			);

			let embedCalls = 0;
			const upsertedVectorIds: string[] = [];
			let findCalls = 0;
			let updateCalls = 0;

			(genAI.models as any).embedContent = async () => {
				embedCalls++;
				return { embeddings: [{ values: new Array(768).fill(0.3) }] };
			};
			(qdrant as any).search = async () => [
				{
					id: "vec_concurrent",
					score: 0.96,
					payload: { userID: "user_a", type: "semantic" },
				},
			];
			(qdrant as any).upsert = async (_col: string, body: any) => {
				for (const pt of body.points) upsertedVectorIds.push(pt.id);
			};
			(SemanticMemoryModel as any).findOne = (filter: any) => ({
				lean: async () => {
					if (filter.processedInteractionIds) {
						return (sharedDoc.processedInteractionIds || []).includes(
							filter.processedInteractionIds,
						)
							? { ...sharedDoc }
							: null;
					}
					if (filter._id === sharedDoc._id && filter.user_id === sharedDoc.user_id) {
						return { ...sharedDoc };
					}
					return null;
				},
			});
			(SemanticMemoryModel as any).find = () => ({
				lean: async () => {
					findCalls++;
					// Return snapshot of sharedDoc at read time (both concurrent callers see stale updatedAt)
					return [{ ...sharedDoc, topics: [...sharedDoc.topics], processedInteractionIds: [...(sharedDoc.processedInteractionIds || [])] }];
				},
			});
			(SemanticMemoryModel as any).findOneAndUpdate = async (
				filter: any,
				update: any,
			) => {
				updateCalls++;
				if (
					filter._id !== sharedDoc._id ||
					filter.user_id !== sharedDoc.user_id ||
					sharedDoc.isActive === false ||
					(filter.updatedAt !== undefined &&
						filter.updatedAt !== sharedDoc.updatedAt) ||
					(filter.processedInteractionIds?.$ne &&
						(sharedDoc.processedInteractionIds || []).includes(
							filter.processedInteractionIds.$ne,
						))
				) {
					return null;
				}
				if (update.$set) Object.assign(sharedDoc, update.$set);
				if (update.$inc?.reinforcementCount) {
					sharedDoc.reinforcementCount =
						(sharedDoc.reinforcementCount || 0) + update.$inc.reinforcementCount;
				}
				if (update.$push?.processedInteractionIds?.$each) {
					sharedDoc.processedInteractionIds = [
						...(sharedDoc.processedInteractionIds || []),
						...update.$push.processedInteractionIds.$each,
					];
				}
				return { ...sharedDoc };
			};

			// Two distinct interactions arrive concurrently with the same timestamp and new topics
			const [resA, resB] = await Promise.all([
				persistValidatedSemanticMemory(
					makeIncoming({
						statement: "I prefer bow builds.",
						topics: ["toram", "archery"],
						relatedEntities: ["bow"],
					}),
					"user_a",
					"msg:101",
					NOW,
				),
				persistValidatedSemanticMemory(
					makeIncoming({
						statement: "I prefer bow builds.",
						topics: ["toram", "sniper"],
						relatedEntities: ["bow"],
					}),
					"user_a",
					"msg:102",
					NOW,
				),
			]);

			assert.strictEqual(resA.action, "reinforced");
			assert.strictEqual(resB.action, "reinforced");
			assert.strictEqual(findCalls, 2);
			assert.ok(updateCalls >= 3, "Expected optimistic-concurrency conflict + retry");
			assert.strictEqual(
				sharedDoc.reinforcementCount,
				3,
				"Both concurrent confirmations must be counted",
			);
			assert.strictEqual(
				sharedDoc.source,
				"repeated_pattern",
				"3rd distinct confirmation must promote to repeated_pattern even under concurrency",
			);
			assert.ok(sharedDoc.topics.includes("archery"));
			assert.ok(sharedDoc.topics.includes("sniper"));
			assert.strictEqual(
				embedCalls,
				2,
				"Must use exactly 1 embedding call per interaction (zero extra embedding calls on vector refresh)",
			);
			assert.ok(
				upsertedVectorIds.every((id) => id === "vec_concurrent"),
				"Vector refreshes during reinforcement must reuse the existing vector_embed_id",
			);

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

			(genAI.models as any).embedContent = async () => ({
				embeddings: [{ values: new Array(768).fill(0.4) }],
			});
			(qdrant as any).search = async () => [
				{
					id: "vec_delhi_stale",
					score: 0.84,
					payload: { userID: "user_a", type: "semantic" },
				},
			];
			(qdrant as any).upsert = async () => {};
			(qdrant as any).delete = async () => {
				throw new Error("Simulated Qdrant delete failure");
			};
			(SemanticMemoryModel as any).findOne = () => ({ lean: async () => null });
			(SemanticMemoryModel as any).find = () => ({ lean: async () => [oldDoc] });
			(SemanticMemoryModel as any).create = async (doc: any) => ({
				_id: "doc_mumbai_new",
				...doc,
			});
			(SemanticMemoryModel as any).findOneAndUpdate = async (
				_filter: any,
				update: any,
			) => {
				Object.assign(oldDoc, update.$set);
				return oldDoc;
			};

			const res = await persistValidatedSemanticMemory(
				makeIncoming({
					category: "life_event",
					statement: "The user moved to Mumbai.",
					source: "direct_statement",
					confidence: 0.9,
					relatedEntities: ["Mumbai"],
				}),
				"user_a",
				"msg:201",
				NOW,
			);

			assert.strictEqual(res.action, "created");
			assert.strictEqual(oldDoc.isActive, false);
			assert.strictEqual(oldDoc.supersededBy, "doc_mumbai_new");
			assert.deepStrictEqual(res.supersededIds, ["doc_delhi_cleanup"]);
			assert.deepStrictEqual(res.vectorCleanupFailures, ["vec_delhi_stale"]);

			console.log("✓ Superseding Qdrant vector cleanup failure surfacing test passed.");
		}
	} finally {
		(genAI.models as any).embedContent = origEmbedContent;
		(qdrant as any).search = origQdrantSearch;
		(qdrant as any).upsert = origQdrantUpsert;
		(qdrant as any).delete = origQdrantDelete;
		(SemanticMemoryModel as any).findOne = origSemFindOne;
		(SemanticMemoryModel as any).find = origSemFind;
		(SemanticMemoryModel as any).create = origSemCreate;
		(SemanticMemoryModel as any).findOneAndUpdate = origSemFindOneAndUpdate;
		(EpisodicMemoryModel as any).find = origEpiFind;
		(RelationshipStateModel as any).findOne = origRelFindOne;
		(ReflectiveMemoryModel as any).find = origRefFind;
	}

	console.log("\nAll MEM-005 Semantic Deduplication & Reinforcement Tests Passed Successfully!");
};

runTests().catch((err) => {
	console.error("MEM-005 tests failed:", err);
	process.exit(1);
});
