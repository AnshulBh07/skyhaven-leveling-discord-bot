import assert from "assert";
import { ChannelType } from "discord.js";
import { CognitionQueue } from "../cognition/queues.ts/cognitionQueue";
import {
	episodicMemoryExtractorPrompt,
	memoryEvaluationPrompt,
	reflectionMemoryExtractorPrompt,
	relationshipMemoryExtractorPrompt,
	semanticMemoryExtractorPrompt,
} from "../cognition/utils/seraphinaCognitionPrompts";
import handleSeraphinaTalk, {
	buildCognitionInteraction,
	buildRetrievalQuery,
	getSpeakerName,
	MAX_COGNITION_CHANNEL_CHARS,
	MAX_COGNITION_CHANNEL_LINES,
	shouldQueueCognition,
} from "../events/messageCreate/handleSeraphinaTalk";
import ChatMemory from "../models/chatMemorySchema";
import {
	invalidateGuildConfigCache,
	setCachedGuildConfig,
} from "../utils/configCache";
import { CONVO_FALLBACK_REPLY } from "../utils/LLMUtils/generateSeraphinaConvoReply";
import { genAI } from "../utils/LLMUtils/seraphinaPrompt";

const runTests = async () => {
	console.log("Starting MEM-002 Cognition & Interaction Context Tests...\n");

	// ============================================================
	// 1. Retrieval Query Tests
	// ============================================================
	{
		assert.strictEqual(
			buildRetrievalQuery("   what weapon do I main?   "),
			"what weapon do I main?",
			"buildRetrievalQuery must trim whitespace and return only the user message",
		);
		assert.strictEqual(
			buildRetrievalQuery(""),
			"",
			"buildRetrievalQuery must return empty string for empty input",
		);
		assert.strictEqual(
			buildRetrievalQuery("   \n\t  "),
			"",
			"buildRetrievalQuery must return empty string for whitespace-only input",
		);

		const query = buildRetrievalQuery("remember my dog Max");
		assert.ok(!query.includes("Previous Seraphina reply"));
		assert.ok(!query.includes("Current"));
		assert.ok(!query.includes("Recent Channel Context"));
		console.log("✓ Retrieval Query tests passed.");
	}

	// ============================================================
	// 2. Speaker Name Fallback Tests
	// ============================================================
	{
		assert.strictEqual(
			getSpeakerName({
				member: { displayName: "GuildNick" },
				author: { displayName: "GlobalName", username: "user_handle" },
			}),
			"GuildNick",
			"Must prefer guild member displayName",
		);
		assert.strictEqual(
			getSpeakerName({
				member: null,
				author: { displayName: "GlobalName", username: "user_handle" },
			}),
			"GlobalName",
			"Must fall back to author.displayName when member is null",
		);
		assert.strictEqual(
			getSpeakerName({
				member: null,
				author: { username: "user_handle" },
			}),
			"user_handle",
			"Must fall back to author.username when displayName is missing",
		);
		assert.strictEqual(
			getSpeakerName({
				member: null,
				author: {},
			}),
			"Unknown",
			"Must fall back to Unknown if all names are missing",
		);
		console.log("✓ Speaker Name fallback tests passed.");
	}

	// ============================================================
	// 3. Cognition Interaction Structure & Channel Bounding Tests
	// ============================================================
	{
		// Without channel context
		const noContext = buildCognitionInteraction(
			"Alice",
			"  I adopted a puppy named Koda today!  ",
			"  Aww, congrats on Koda!  ",
			"",
		);

		assert.ok(noContext.includes("## Current Speaker (Target User)\nAlice"));
		assert.ok(
			noContext.includes(
				"## Current User Message\nAlice: I adopted a puppy named Koda today!",
			),
		);
		assert.ok(
			noContext.includes(
				"## Seraphina's Actual Reply\nSeraphina: Aww, congrats on Koda!",
			),
		);
		assert.ok(
			!noContext.includes("Recent Channel Context"),
			"Must omit Recent Channel Context section when empty",
		);
		assert.ok(
			!noContext.includes("Previous Seraphina reply"),
			"Must never include previous ChatMemory reply",
		);

		// Whitespace-only channel context must also be omitted
		const wsContext = buildCognitionInteraction(
			"Alice",
			"hello there",
			"hey!",
			"   \n  \t  ",
		);
		assert.ok(!wsContext.includes("Recent Channel Context"));

		// With channel context exceeding 5 lines — keep latest 5 in chronological order
		const eightLines = [
			"Bob : msg 1",
			"Carol : msg 2",
			"Dave : msg 3",
			"Bob : msg 4",
			"Carol : msg 5",
			"Dave : msg 6",
			"Bob : msg 7",
			"Carol : msg 8",
		].join("\n");

		const withBoundedLines = buildCognitionInteraction(
			"Alice",
			"yeah I agree with Carol",
			"Same here, Carol made a good point.",
			eightLines,
		);

		assert.ok(
			withBoundedLines.includes(
				"## Recent Channel Context — Read-Only Background Reference\n",
			),
		);
		const ctxSection = withBoundedLines.split(
			"## Recent Channel Context — Read-Only Background Reference\n",
		)[1];
		const ctxLines = ctxSection.split("\n");
		assert.strictEqual(
			ctxLines.length,
			MAX_COGNITION_CHANNEL_LINES,
			"Channel context must be capped at 5 lines",
		);
		assert.deepStrictEqual(
			ctxLines,
			[
				"Bob : msg 4",
				"Carol : msg 5",
				"Dave : msg 6",
				"Bob : msg 7",
				"Carol : msg 8",
			],
			"Must retain latest 5 lines in chronological order",
		);

		// With channel context exceeding 800 characters
		const longLines = [
			`Bob : ${"a".repeat(300)}`,
			`Carol : ${"b".repeat(300)}`,
			`Dave : ${"c".repeat(300)}`,
			`Eve : ${"d".repeat(300)}`,
		].join("\n");

		const withBoundedChars = buildCognitionInteraction(
			"Alice",
			"that makes sense",
			"Glad it helps.",
			longLines,
		);
		const charCtxSection = withBoundedChars.split(
			"## Recent Channel Context — Read-Only Background Reference\n",
		)[1];
		assert.ok(
			charCtxSection.length <= MAX_COGNITION_CHANNEL_CHARS,
			`Channel context length (${charCtxSection.length}) must not exceed ${MAX_COGNITION_CHANNEL_CHARS}`,
		);
		assert.ok(
			charCtxSection.includes("Dave : ") && charCtxSection.includes("Eve : "),
			"Must keep the most recent lines that fit within 800 characters",
		);
		assert.ok(
			charCtxSection.indexOf("Dave : ") < charCtxSection.indexOf("Eve : "),
			"Must preserve chronological order when character-bounded",
		);

		// Single huge line > 800 chars must truncate cleanly while preserving speaker prefix
		const singleHugeLine = `Bob : ${"x".repeat(1200)}`;
		const withHugeLine = buildCognitionInteraction(
			"Alice",
			"whoa",
			"That was a long story.",
			singleHugeLine,
		);
		const hugeCtxSection = withHugeLine.split(
			"## Recent Channel Context — Read-Only Background Reference\n",
		)[1];
		assert.strictEqual(hugeCtxSection.length, MAX_COGNITION_CHANNEL_CHARS);
		assert.ok(hugeCtxSection.startsWith("Bob : "));
		console.log("✓ Cognition Interaction structure & bounding tests passed.");
	}

	// ============================================================
	// 4. Queue Eligibility Tests
	// ============================================================
	{
		assert.strictEqual(shouldQueueCognition("", "Valid reply", false), false);
		assert.strictEqual(shouldQueueCognition("   ", "Valid reply", false), false);
		assert.strictEqual(shouldQueueCognition("hi", "Hey!", true), false);
		assert.strictEqual(shouldQueueCognition("I main halberd", "", false), false);
		assert.strictEqual(
			shouldQueueCognition("I main halberd", "   \n ", false),
			false,
		);
		assert.strictEqual(
			shouldQueueCognition("I main halberd", CONVO_FALLBACK_REPLY, false),
			false,
		);
		assert.strictEqual(
			shouldQueueCognition("I main halberd", "Halberd is awesome!", false),
			true,
		);
		console.log("✓ Queue eligibility tests passed.");
	}

	// ============================================================
	// 5. Speaker Attribution Rules in All 5 Cognition Prompts
	// ============================================================
	{
		const allPrompts = [
			memoryEvaluationPrompt,
			episodicMemoryExtractorPrompt,
			semanticMemoryExtractorPrompt,
			relationshipMemoryExtractorPrompt,
			reflectionMemoryExtractorPrompt,
		];

		for (const prompt of allPrompts) {
			assert.ok(
				prompt.includes("## Speaker Attribution Rules"),
				"Every cognition prompt must contain ## Speaker Attribution Rules",
			);
			assert.ok(
				prompt.includes("Current Speaker (Target User)"),
				"Every cognition prompt must reference Current Speaker (Target User)",
			);
			assert.ok(
				prompt.includes(
					"Recent Channel Context — Read-Only Background Reference",
				),
				"Every cognition prompt must reference Recent Channel Context — Read-Only Background Reference",
			);
		}
		console.log("✓ Speaker Attribution Rules verified across all 5 cognition prompts.");
	}

	// ============================================================
	// 6. End-to-End Queue Delivery Gate & Retrieval Isolation Tests
	// ============================================================
	const TEST_GUILD_ID = "guild_mem002_test";
	const BOT_ID = "bot_seraphina_mem002";

	const origFindOne = ChatMemory.findOne;
	const origFindOneAndUpdate = ChatMemory.findOneAndUpdate;
	const origEmbedContent = genAI.models.embedContent;
	const origChatsCreate = genAI.chats.create;

	CognitionQueue.length = 0;
	setCachedGuildConfig(TEST_GUILD_ID, {
		serverID: TEST_GUILD_ID,
		moodConfig: { seraphinaMood: "serene" },
	} as any);

	const makeFakeMessage = (
		content: string,
		sendImpl: (payload: any) => Promise<any>,
		recentMessages: Array<{
			id: string;
			author: { id: string; username: string };
			member?: { displayName: string } | null;
			content: string;
			createdTimestamp: number;
		}> = [],
	) => {
		const map = new Map<string, any>();
		// Discord returns newest-first before handler reverses
		for (const m of [...recentMessages].reverse()) {
			map.set(m.id, m);
		}
		return {
			id: "msg_current_1",
			content,
			guild: { id: TEST_GUILD_ID },
			author: {
				id: "user_alice_mem002",
				displayName: "AliceGlobal",
				username: "alice_user",
			},
			member: { displayName: "AliceNick" },
			attachments: new Map(),
			channel: {
				type: ChannelType.GuildText,
				messages: {
					fetch: async () => map,
				},
				send: sendImpl,
			},
		} as any;
	};

	const fakeClient = { user: { id: BOT_ID } } as any;

	try {
		// 6A: Cognition NOT queued before Discord delivery, IS queued after delivery,
		// retrieval receives ONLY userMsg (never legacy Toram ChatMemory tail)
		{
			CognitionQueue.length = 0;
			const embeddedTexts: string[] = [];
			let queueLengthDuringSend = -1;

			(ChatMemory as any).findOne = async () => ({
				userID: "user_alice_mem002",
				messages: [
					{
						role: "model",
						content: "**Legacy Toram Guide** MP Cost: 400...",
						timeStamp: Date.now() - 5000,
					},
				],
			});
			(ChatMemory as any).findOneAndUpdate = async () => ({
				userID: "user_alice_mem002",
				messages: [],
			});
			(genAI.models as any).embedContent = async (req: any) => {
				embeddedTexts.push(req.contents);
				// Return undefined embeddings so Qdrant/Mongo retrieval calls are skipped cleanly
				return { embeddings: undefined };
			};
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({
					text: "That halberd build sounds super fun!",
				}),
			});

			const msg = makeFakeMessage(
				"s! I just switched to halberd main today",
				async () => {
					queueLengthDuringSend = CognitionQueue.length;
				},
				[
					{
						id: "msg_bob_1",
						author: { id: "user_bob_1", username: "bob" },
						member: { displayName: "Bob" },
						content: "Anyone switching weapons this week?",
						createdTimestamp: Date.now() - 2000,
					},
				],
			);

			await handleSeraphinaTalk(fakeClient, msg);

			assert.deepStrictEqual(
				embeddedTexts,
				["I just switched to halberd main today"],
				"Retrieval query must contain ONLY trimmed userMsg (no legacy Toram reply or channel context)",
			);
			assert.strictEqual(
				queueLengthDuringSend,
				0,
				"Cognition must NOT be queued before channel.send() finishes",
			);
			assert.strictEqual(
				CognitionQueue.length,
				1,
				"Cognition must be queued after successful reply and Discord delivery",
			);

			const job = CognitionQueue[0];
			assert.strictEqual(job.userId, "user_alice_mem002");
			assert.ok(job.interaction.includes("## Current Speaker (Target User)\nAliceNick"));
			assert.ok(
				job.interaction.includes(
					"## Current User Message\nAliceNick: I just switched to halberd main today",
				),
			);
			assert.ok(
				job.interaction.includes(
					"## Seraphina's Actual Reply\nSeraphina: That halberd build sounds super fun!",
				),
			);
			assert.ok(
				job.interaction.includes(
					"## Recent Channel Context — Read-Only Background Reference\nBob : Anyone switching weapons this week?",
				),
			);
			assert.ok(
				!job.interaction.includes("Legacy Toram Guide"),
				"Legacy ChatMemory reply must never appear in cognition payload",
			);
			console.log("✓ Delivery gate 1 passed: Cognition queued only after channel.send() with clean retrieval and actual reply.");
		}

		// 6B: Cognition NOT queued when channel.send() throws/fails
		{
			CognitionQueue.length = 0;
			const msg = makeFakeMessage(
				"s! I started learning Rust this week",
				async () => {
					throw new Error("Simulated Discord send failure");
				},
			);

			await handleSeraphinaTalk(fakeClient, msg);

			assert.strictEqual(
				CognitionQueue.length,
				0,
				"Cognition must NOT be queued when channel.send() fails",
			);
			console.log("✓ Delivery gate 2 passed: Cognition not queued when Discord delivery fails.");
		}

		// 6C: Cognition NOT queued when Gemini returns fallback error reply
		{
			CognitionQueue.length = 0;
			let sentContent = "";
			(genAI.chats as any).create = () => ({
				sendMessage: async () => {
					throw new Error("Simulated Gemini outage");
				},
			});

			const msg = makeFakeMessage(
				"s! My birthday is next Friday",
				async (payload: any) => {
					sentContent = payload.content;
				},
			);

			await handleSeraphinaTalk(fakeClient, msg);

			assert.strictEqual(sentContent, CONVO_FALLBACK_REPLY);
			assert.strictEqual(
				CognitionQueue.length,
				0,
				"Cognition must NOT be queued for CONVO_FALLBACK_REPLY",
			);
			console.log("✓ Delivery gate 3 passed: Cognition not queued when Gemini returns fallback error.");
		}

		// 6D: Empty ("s!") and trivial ("s! hi") messages skip embedding retrieval and do NOT queue cognition
		{
			CognitionQueue.length = 0;
			let embedCalls = 0;
			(genAI.models as any).embedContent = async () => {
				embedCalls++;
				return { embeddings: undefined };
			};
			(genAI.chats as any).create = () => ({
				sendMessage: async () => ({ text: "Hey there!" }),
			});

			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage("s!   ", async () => {}),
			);
			await handleSeraphinaTalk(
				fakeClient,
				makeFakeMessage("s! hi", async () => {}),
			);

			assert.strictEqual(
				embedCalls,
				0,
				"Empty and trivial messages must skip embedding/Qdrant retrieval",
			);
			assert.strictEqual(
				CognitionQueue.length,
				0,
				"Empty and trivial messages must NOT be queued for cognition",
			);
			console.log("✓ Delivery gate 4 passed: Empty and trivial messages skip retrieval and cognition queue.");
		}
	} finally {
		CognitionQueue.length = 0;
		invalidateGuildConfigCache(TEST_GUILD_ID);
		(ChatMemory as any).findOne = origFindOne;
		(ChatMemory as any).findOneAndUpdate = origFindOneAndUpdate;
		(genAI.models as any).embedContent = origEmbedContent;
		(genAI.chats as any).create = origChatsCreate;
	}

	console.log("\nAll MEM-002 Cognition & Interaction Context Tests Passed Successfully!");
};

runTests().catch((err) => {
	console.error("MEM-002 tests failed:", err);
	process.exit(1);
});
