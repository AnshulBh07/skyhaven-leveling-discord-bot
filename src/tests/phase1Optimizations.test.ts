import assert from "assert";
import { ChannelType } from "discord.js";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import { evaluateMemory } from "../cognition/utils/memoryEvaluation";
import { openai } from "../cognition/utils/openai";
import {
	extractEpisodicMemory,
	extractReflectionMemory,
	extractRelationshipMemory,
	extractSemanticMemory,
} from "../cognition/vector/memoryExtractors";
import { qdrant } from "../cognition/vector/qdrant";
import { retriveRelatedMemories } from "../cognition/vector/retrieveMemories";
import { runCognition } from "../cognition/vector/runCognition";
import handleSeraphinaTalk from "../events/messageCreate/handleSeraphinaTalk";
import ChatMemory from "../models/chatMemorySchema";
import EpisodicMemoryModel from "../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../models/cognition/semanticMemorySchema";
import {
	invalidateGuildConfigCache,
	setCachedGuildConfig,
} from "../utils/configCache";
import { generateSeraphinaConvoReply } from "../utils/LLMUtils/generateSeraphinaConvoReply";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";

const runTests = async () => {
	console.log("Starting Phase 1 Conservative Optimisation Regression Tests...\n");

	const origEmbedContent = genAI.models.embedContent;
	const origChatsCreate = genAI.chats.create;
	const origQdrantSearch = qdrant.search;
	const origQdrantUpsert = qdrant.upsert;
	const origEpiFind = EpisodicMemoryModel.find;
	const origSemFind = SemanticMemoryModel.find;
	const origSemFindOne = SemanticMemoryModel.findOne;
	const origSemCreate = SemanticMemoryModel.create;
	const origRelFindOne = RelationshipStateModel.findOne;
	const origRefFind = ReflectiveMemoryModel.find;
	const origChatFindOne = ChatMemory.findOne;
	const origChatFindOneAndUpdate = ChatMemory.findOneAndUpdate;
	const origOpenAiParse = openai.responses.parse;

	const TEST_GUILD_ID = "guild_phase1_opt_test";
	const BOT_ID = "bot_phase1_opt_test";

	try {
		// ============================================================
		// 1. Empty Qdrant results skip MongoDB hydration & emit no empty headings
		// ============================================================
		{
			let epiFindCalls = 0;
			let semFindCalls = 0;
			const capturedQdrantFilters: Array<{ collection: string; filter: any }> = [];

			(genAI.models as any).embedContent = async () => ({
				embeddings: [{ values: new Array(768).fill(0.2) }],
			});
			(qdrant as any).search = async (collection: string, opts: any) => {
				capturedQdrantFilters.push({ collection, filter: opts.filter });
				return [];
			};
			(EpisodicMemoryModel as any).find = () => {
				epiFindCalls++;
				return { lean: async () => [] };
			};
			(SemanticMemoryModel as any).find = () => {
				semFindCalls++;
				return { lean: async () => [] };
			};
			(RelationshipStateModel as any).findOne = () => ({
				lean: async () => null,
			});
			(ReflectiveMemoryModel as any).find = () => ({
				sort: () => ({ limit: () => ({ lean: async () => [] }) }),
			});

			const result = await retriveRelatedMemories("hello world", "user_empty_1");

			assert.strictEqual(
				epiFindCalls,
				0,
				"EpisodicMemoryModel.find must be skipped when Qdrant returns no vector IDs",
			);
			assert.strictEqual(
				semFindCalls,
				0,
				"SemanticMemoryModel.find must be skipped when Qdrant returns no vector IDs",
			);
			assert.strictEqual(
				capturedQdrantFilters.length,
				2,
				"Both Qdrant collections must still be searched",
			);
			for (const qf of capturedQdrantFilters) {
				assert.deepStrictEqual(qf.filter, {
					must: [{ key: "userID", match: { value: "user_empty_1" } }],
				});
			}
			assert.strictEqual(
				result,
				"",
				"Empty memory results must return empty string with no empty headings",
			);
			assert.ok(!result.includes("## Relevant Experiences"));
			assert.ok(!result.includes("## Known Truths"));
			console.log("✓ Test 1 passed: Empty Qdrant results skip MongoDB hydration and emit no empty headings.");
		}

		// ============================================================
		// 2. Qdrant hits that resolve to 0 active MongoDB docs emit no empty headings
		// ============================================================
		{
			let epiFindCalls = 0;
			let semFindCalls = 0;

			(genAI.models as any).embedContent = async () => ({
				embeddings: [{ values: new Array(768).fill(0.2) }],
			});
			(qdrant as any).search = async (collection: string) => [
				{
					id: `${collection}_stale_1`,
					score: 0.8,
					payload: { userID: "user_stale_1", type: collection === "semantic_memories" ? "semantic" : "episodic" },
				},
			];
			(EpisodicMemoryModel as any).find = () => {
				epiFindCalls++;
				return { lean: async () => [] };
			};
			(SemanticMemoryModel as any).find = () => {
				semFindCalls++;
				return { lean: async () => [] };
			};
			(RelationshipStateModel as any).findOne = () => ({
				lean: async () => null,
			});
			(ReflectiveMemoryModel as any).find = () => ({
				sort: () => ({ limit: () => ({ lean: async () => [] }) }),
			});

			const result = await retriveRelatedMemories("any query", "user_stale_1");

			assert.strictEqual(epiFindCalls, 1);
			assert.strictEqual(semFindCalls, 1);
			assert.strictEqual(
				result,
				"",
				"Zero hydrated memories must produce empty string and no empty headings",
			);
			console.log("✓ Test 2 passed: Zero hydrated active memories emit no empty headings.");
		}

		// ============================================================
		// 3. Non-empty semantic-only retrieval omits empty episodic heading and preserves semantic formatting
		// ============================================================
		{
			let epiFindCalls = 0;
			let semFindCalls = 0;

			(genAI.models as any).embedContent = async () => ({
				embeddings: [{ values: new Array(768).fill(0.2) }],
			});
			(qdrant as any).search = async (collection: string) => {
				if (collection === "episodic_memories") return [];
				return [
					{
						id: "vec_sem_only_1",
						score: 0.85,
						payload: { userID: "user_sem_only", type: "semantic" },
					},
				];
			};
			(EpisodicMemoryModel as any).find = () => {
				epiFindCalls++;
				return { lean: async () => [] };
			};
			(SemanticMemoryModel as any).find = () => {
				semFindCalls++;
				return {
					lean: async () => [
						{
							memoryVersion: 1,
							source: "direct_statement",
							category: "preference",
							statement: "User prefers teal.",
							confidence: 0.95,
							stability: 0.8,
							significance: 0.7,
							topics: ["colour"],
							relatedEntities: [],
							emotionalIntensity: 0,
							recallStrength: 0.8,
							user_id: "user_sem_only",
							createdAt: 1_750_000_000_000,
							updatedAt: 1_750_000_000_000,
							times_recalled: 0,
							vector_embed_id: "vec_sem_only_1",
							isActive: true,
						},
					],
				};
			};
			(RelationshipStateModel as any).findOne = () => ({
				lean: async () => null,
			});
			(ReflectiveMemoryModel as any).find = () => ({
				sort: () => ({ limit: () => ({ lean: async () => [] }) }),
			});

			const result = await retriveRelatedMemories("favourite colour?", "user_sem_only");

			assert.strictEqual(epiFindCalls, 0, "Empty episodic Qdrant hits must skip EpisodicMemoryModel.find");
			assert.strictEqual(semFindCalls, 1, "Non-empty semantic Qdrant hits must query SemanticMemoryModel.find");
			assert.ok(!result.includes("## Relevant Experiences"), "Empty episodic section must be omitted");
			assert.ok(result.includes("## Known Truths"), "Non-empty semantic heading must be preserved");
			assert.ok(result.includes("User prefers teal."), "Non-empty semantic statement must be preserved");
			console.log("✓ Test 3 passed: Non-empty retrieval preserves headings/content while omitting empty sections.");
		}

		// ============================================================
		// 4. generateSeraphinaConvoReply ChatMemory read behaviour (null vs doc vs omitted)
		// ============================================================
		{
			let findOneCalls = 0;
			const capturedHistories: any[][] = [];

			(ChatMemory as any).findOne = async (filter: any) => {
				findOneCalls++;
				if (filter.userID === "user_omitted_arg") {
					return {
						userID: "user_omitted_arg",
						messages: [
							{ role: "user", content: "Prior user turn", timeStamp: 100 },
							{ role: "model", content: "Prior model turn", timeStamp: 200 },
						],
					};
				}
				return null;
			};
			(ChatMemory as any).findOneAndUpdate = async () => ({
				userID: "any",
				messages: [],
			});
			(genAI.chats as any).create = (opts: any) => {
				capturedHistories.push(opts.history);
				return {
					sendMessage: async () => ({ text: "Natural reply." }),
				};
			};

			// 4A: Explicit null supplied by caller -> 0 ChatMemory.findOne calls
			findOneCalls = 0;
			await generateSeraphinaConvoReply(
				"serene",
				"user_explicit_null",
				"Hello!",
				"",
				"",
				null,
			);
			assert.strictEqual(
				findOneCalls,
				0,
				"Passing explicit null as existingMemory must NOT trigger a second ChatMemory.findOne query",
			);
			assert.deepStrictEqual(capturedHistories[capturedHistories.length - 1], []);

			// 4B: Existing document supplied by caller -> 0 ChatMemory.findOne calls
			findOneCalls = 0;
			await generateSeraphinaConvoReply(
				"serene",
				"user_existing_doc",
				"Hello again!",
				"",
				"",
				{
					userID: "user_existing_doc",
					messages: [
						{ role: "user", content: "First", timeStamp: 10 },
						{ role: "model", content: "Reply", timeStamp: 20 },
					],
				},
			);
			assert.strictEqual(
				findOneCalls,
				0,
				"Passing an existing ChatMemory document must NOT trigger ChatMemory.findOne",
			);
			assert.strictEqual(capturedHistories[capturedHistories.length - 1].length, 2);

			// 4C: Argument omitted (undefined) -> preserves original ChatMemory.findOne lookup
			findOneCalls = 0;
			await generateSeraphinaConvoReply(
				"serene",
				"user_omitted_arg",
				"Remember last turn?",
				"",
				"",
			);
			assert.strictEqual(
				findOneCalls,
				1,
				"Omitting existingMemory must preserve the ChatMemory.findOne lookup",
			);
			const omittedHistory = capturedHistories[capturedHistories.length - 1];
			assert.strictEqual(omittedHistory.length, 2);
			assert.strictEqual(omittedHistory[0].parts?.[0]?.text, "Prior user turn");
			console.log("✓ Test 4 passed: generateSeraphinaConvoReply distinguishes null, document, and omitted existingMemory.");
		}

		// ============================================================
		// 5. handleSeraphinaTalk queries ChatMemory only ONCE for a brand-new user (null) & runs concurrently
		// ============================================================
		{
			CognitionQueue.length = 0;
			setCachedGuildConfig(TEST_GUILD_ID, {
				serverID: TEST_GUILD_ID,
				moodConfig: { seraphinaMood: "serene" },
			} as any);

			let findOneCalls = 0;
			let chatFindOnePending = false;
			let fetchStartedWhileChatPending = false;

			(ChatMemory as any).findOne = async () => {
				findOneCalls++;
				chatFindOnePending = true;
				await new Promise((r) => setTimeout(r, 15));
				chatFindOnePending = false;
				return null;
			};
			(ChatMemory as any).findOneAndUpdate = async () => ({
				userID: "user_new_concurrent",
				messages: [],
			});
			(genAI.models as any).embedContent = async () => ({
				embeddings: undefined,
			});
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "Welcome to Skyhaven!" }),
			});

			const fakeMsg: any = {
				id: "msg_phase1_new_1",
				content: "s! I just joined the guild today",
				guild: { id: TEST_GUILD_ID },
				author: { id: "user_new_concurrent", username: "newbie" },
				member: { displayName: "Newbie" },
				attachments: new Map(),
				channel: {
					type: ChannelType.GuildText,
					messages: {
						fetch: async () => {
							if (chatFindOnePending) {
								fetchStartedWhileChatPending = true;
							}
							return new Map();
						},
					},
					send: async () => {},
				},
			};

			await handleSeraphinaTalk({ user: { id: BOT_ID } } as any, fakeMsg);

			assert.strictEqual(
				findOneCalls,
				1,
				"handleSeraphinaTalk must query ChatMemory.findOne exactly once even when user has no existing document (null)",
			);
			assert.strictEqual(
				fetchStartedWhileChatPending,
				true,
				"ChatMemory.findOne must run concurrently with channel.messages.fetch / retrieval",
			);
			CognitionQueue.length = 0;
			console.log("✓ Test 5 passed: handleSeraphinaTalk queries ChatMemory once (even when null) and runs concurrently.");
		}

		// ============================================================
		// 6. Cognition evaluation -> extraction order remains separate & incomplete responses are rejected safely
		// ============================================================
		{
			const callSequence: string[] = [];

			(openai.responses as any).parse = async (req: any) => {
				const schemaName = req?.text?.format?.name || "unknown";
				callSequence.push(schemaName);

				if (schemaName === "memory_evaluation") {
					return {
						status: "completed",
						incomplete_details: null,
						output_parsed: {
							shouldCreateMemory: true,
							reason: "User stated a durable preference",
							memoryTypes: {
								episodic: false,
								semantic: true,
								relationship: false,
								reflectionCandidate: false,
							},
							emotionalSignificance: 0.1,
							narrativeSignificance: 0.2,
							relationshipSignificance: 0.1,
						},
					};
				}
				if (schemaName === "semantic_memory") {
					return {
						status: "completed",
						incomplete_details: null,
						output_parsed: {
							category: "preference",
							source: "direct_statement",
							statement: "User prefers katana builds.",
							confidence: 0.9,
							stability: 0.8,
							significance: 0.7,
							topics: ["toram", "katana"],
							relatedEntities: ["katana"],
							emotionalIntensity: 0.1,
							recallStrength: 0.7,
						},
					};
				}
				return { status: "completed", output_parsed: null };
			};

			(RelationshipStateModel as any).findOne = async () => null;
			(SemanticMemoryModel as any).findOne = () => ({ lean: async () => null });
			(SemanticMemoryModel as any).find = () => ({ lean: async () => [] });
			(SemanticMemoryModel as any).create = async (doc: any) => ({ _id: "sem_doc_1", ...doc });
			(genAI.models as any).embedContent = async () => ({
				embeddings: [{ values: new Array(768).fill(0.1) }],
			});
			(qdrant as any).search = async () => [];
			(qdrant as any).upsert = async () => ({ status: "ok" });

			await runCognition(
				"## Current Speaker (Target User)\nAlice\n\n## Current User Message\nAlice: I prefer katana builds.\n\n## Seraphina's Actual Reply\nSeraphina: Katana is stylish!",
				"user_cog_order_1",
				"interaction_order_1",
			);

			assert.deepStrictEqual(
				callSequence,
				["memory_evaluation", "semantic_memory"],
				"Cognition must keep evaluation and extraction as separate calls in original order",
			);

			// Incomplete response safety checks across evaluator and all 4 extractors
			(openai.responses as any).parse = async () => ({
				status: "incomplete",
				incomplete_details: { reason: "max_output_tokens" },
				output_parsed: { shouldCreateMemory: true, statement: "Partial truncated output" },
			});

			assert.strictEqual(await evaluateMemory("test"), undefined);
			assert.strictEqual(await extractSemanticMemory("test"), undefined);
			assert.strictEqual(await extractEpisodicMemory("test"), undefined);
			assert.strictEqual(await extractRelationshipMemory("test", "old"), undefined);
			assert.strictEqual(await extractReflectionMemory("test"), undefined);
			console.log("✓ Test 6 passed: Evaluation -> extraction order preserved and incomplete responses safely rejected.");
		}

		// ============================================================
		// 7. Schema-level index declarations verified (non-unique, non-conflicting)
		// ============================================================
		{
			const semIndexes = SemanticMemoryModel.schema.indexes();
			const hasSemIdempotency = semIndexes.some(
				([fields, opts]) =>
					fields.user_id === 1 &&
					fields.processedInteractionIds === 1 &&
					!opts?.unique,
			);
			const hasSemUserVec = semIndexes.some(
				([fields, opts]) =>
					fields.user_id === 1 &&
					fields.vector_embed_id === 1 &&
					!opts?.unique,
			);
			assert.strictEqual(hasSemIdempotency, true, "SemanticMemorySchema must declare non-unique { user_id: 1, processedInteractionIds: 1 }");
			assert.strictEqual(hasSemUserVec, true, "SemanticMemorySchema must declare non-unique { user_id: 1, vector_embed_id: 1 }");

			const epiIndexes = EpisodicMemoryModel.schema.indexes();
			const hasEpiUserVec = epiIndexes.some(
				([fields, opts]) =>
					fields.user_id === 1 &&
					fields.vector_embed_id === 1 &&
					!opts?.unique,
			);
			assert.strictEqual(hasEpiUserVec, true, "EpisodicMemorySchema must declare non-unique { user_id: 1, vector_embed_id: 1 }");
			console.log("✓ Test 7 passed: Non-unique compound schema index declarations verified.");
		}
	} finally {
		CognitionQueue.length = 0;
		invalidateGuildConfigCache(TEST_GUILD_ID);
		(genAI.models as any).embedContent = origEmbedContent;
		(genAI.chats as any).create = origChatsCreate;
		(qdrant as any).search = origQdrantSearch;
		(qdrant as any).upsert = origQdrantUpsert;
		(EpisodicMemoryModel as any).find = origEpiFind;
		(SemanticMemoryModel as any).find = origSemFind;
		(SemanticMemoryModel as any).findOne = origSemFindOne;
		(SemanticMemoryModel as any).create = origSemCreate;
		(RelationshipStateModel as any).findOne = origRelFindOne;
		(ReflectiveMemoryModel as any).find = origRefFind;
		(ChatMemory as any).findOne = origChatFindOne;
		(ChatMemory as any).findOneAndUpdate = origChatFindOneAndUpdate;
		(openai.responses as any).parse = origOpenAiParse;
	}

	console.log("\nAll Phase 1 Conservative Optimisation Regression Tests Passed Successfully!");
};

runTests().catch((err) => {
	console.error("Phase 1 regression tests failed:", err);
	process.exit(1);
});
