import { buildEmbeddingText } from "../utils/embeddingsTextBuilder";
import { evaluateMemory } from "../utils/memoryEvaluation";
import {
	extractEpisodicMemory,
	extractReflectionMemory,
	extractRelationshipMemory,
	extractSemanticMemory,
} from "./memoryExtractors";
import { evaluateBeliefTrust } from "../utils/semanticBeliefsFilter";
import { episodicMemorySchema } from "../zodValidation/inferEpisodicMemory";
import { reflectiveMemorySchema } from "../zodValidation/inferReflectionMemory";
import { relationshipMemorySchema } from "../zodValidation/inferRelationshipState";
import { semanticMemorySchema } from "../zodValidation/inferSemanticMemory";
import { generateEmbedding } from "./generateEmbedding";
import { deleteVector, insertVector, searchVector, VECTOR_SIZE } from "./qdrant";
import {
	QdrantPayload,
	SemanticMemory,
	StoredRelationshipMemory,
	StoredSemanticMemory,
} from "../utils/memoryArchitectureTypes";
import {
	computeReinforcedMemoryUpdate,
	findContradictedSemanticCandidates,
	findDuplicateSemanticCandidate,
	getCompatibleCategories,
	MAX_PROCESSED_INTERACTION_IDS,
} from "../utils/semanticMemoryDeduplication";
import EpisodicMemoryModel from "../../models/cognition/episodicMemorySchema";
import SemanticMemoryModel from "../../models/cognition/semanticMemorySchema";
import RelationshipStateModel from "../../models/cognition/relationshipStateSchema";
import ReflectiveMemoryModel from "../../models/cognition/reflectiveMemorySchema";

const formRelationshipSate = (state: StoredRelationshipMemory | null) => {
	if (!state)
		return "User is a fresh user and has no old relationship with Seraphina";

	return `
		Existing Relationship State

		Overall Impression:
		${state.overallImpression}

		Emotional Associations:
		${state.emotionalAssociations.join(", ")}

		Perceived Traits:
		${state.perceivedTraits.join(", ")}

		Communication Patterns:
		${state.communicationPatterns.join(", ")}

		Attachment Level:
		${state.attachmentLevel.toFixed(2)}

		Trust Level:
		${state.trustLevel.toFixed(2)}

		Familiarity Level:
		${state.familiarityLevel.toFixed(2)}

		Emotional Safety:
		${state.emotionalSafety.toFixed(2)}

		Recurring Dynamics:
		${state.recurringDynamics.join(", ")}

		Inside Jokes:
		${state.insideJokes.join(", ")}

		Unresolved Tensions:
		${state.unresolvedTensions.join(", ")}

		Behavioral Expectations:
		${state.behavioralExpectations.join(", ")}

		Last Interaction Summary:
		${state.lastInteractionSummary}

		Relationship Narrative:
		${state.relationshipNarrative}
	`;
};

const handleEpisodicMemory = async (interaction: string, user_id: string) => {
	try {
		const episodicResult = await extractEpisodicMemory(interaction);

		const parsed = episodicMemorySchema.safeParse(episodicResult);

		if (episodicResult && parsed.success) {
			console.log("Extracted episodic memory ");
			const memory = parsed.data;

			// now that our LLM response is valid we will create embeddings for the result
			const text = buildEmbeddingText(memory, "episodic");

			if (text.trim().length) {
				const vectorEmbed = await generateEmbedding(text);

				if (vectorEmbed.length === VECTOR_SIZE) {
					// now save in vector db (qdrant)
					const vectorID = crypto.randomUUID();

					const qdrant_payload: QdrantPayload = {
						userID: user_id,
						type: "episodic",
					};

					await insertVector(
						vectorEmbed,
						"episodic_memories",
						vectorID,
						qdrant_payload,
					);

					try {
						await EpisodicMemoryModel.create({
							...memory,
							times_recalled: 0,
							createdAt: Date.now(),
							updatedAt: Date.now(),
							user_id: user_id,
							vector_embed_id: vectorID,
						});
					} catch (mongoErr) {
						console.error(
							"MongoDB write failed for episodic memory; rolling back Qdrant vector:",
							mongoErr,
						);
						const rolledBack = await deleteVector("episodic_memories", vectorID);
						if (!rolledBack) {
							console.error(
								"Qdrant rollback failed for episodic memory; orphaned vector may remain:",
								{ vectorID, user_id },
							);
						}
						throw mongoErr;
					}
				}
			}
		}
	} catch (err) {
		console.error(
			"Error while handling episodic memory extraction and storage function : ",
			err,
		);
	}
};

export interface SemanticPersistenceResult {
	action: "created" | "reinforced" | "skipped";
	reason?: string;
	memoryId?: unknown;
	vectorId?: string;
	supersededIds?: string[];
	supersedeFailures?: string[];
	vectorCleanupFailures?: string[];
}

export const persistValidatedSemanticMemory = async (
	memory: SemanticMemory,
	user_id: string,
	interactionId?: string,
	now: number = Date.now(),
): Promise<SemanticPersistenceResult> => {
	const normalizedInteractionId =
		typeof interactionId === "string" && interactionId.trim().length > 0
			? interactionId.trim()
			: undefined;

	// Fast-path idempotency: if this interaction was already processed for this user, do nothing
	if (normalizedInteractionId) {
		const alreadyProcessed = (await SemanticMemoryModel.findOne({
			user_id: user_id,
			isActive: { $ne: false },
			processedInteractionIds: normalizedInteractionId,
		}).lean()) as StoredSemanticMemory | null;

		if (alreadyProcessed) {
			return {
				action: "skipped",
				reason: "duplicate_interaction_id",
				memoryId: alreadyProcessed._id,
				vectorId: alreadyProcessed.vector_embed_id,
			};
		}
	}

	const text = buildEmbeddingText(memory, "semantic");
	if (!text.length) {
		return { action: "skipped", reason: "empty_embedding_text" };
	}

	const vectorEmbed = await generateEmbedding(text);
	if (vectorEmbed.length !== VECTOR_SIZE) {
		return { action: "skipped", reason: "invalid_embedding_size" };
	}

	// User-scoped candidate lookup across Qdrant and active MongoDB records
	const qdrantResults = await searchVector(
		vectorEmbed,
		user_id,
		"semantic_memories",
	);
	const scoreMap = new Map(qdrantResults.map((r) => [r.id, r.score]));
	const vectorIDs = qdrantResults.map((r) => r.id);
	const compatibleCategories = getCompatibleCategories(memory.category);

	const candidateFilter = vectorIDs.length
		? {
				user_id: user_id,
				isActive: { $ne: false },
				$or: [
					{ vector_embed_id: { $in: vectorIDs } },
					{ category: { $in: compatibleCategories } },
				],
			}
		: {
				user_id: user_id,
				isActive: { $ne: false },
				category: { $in: compatibleCategories },
			};

	const candidates = (await SemanticMemoryModel.find(
		candidateFilter,
	).lean()) as StoredSemanticMemory[];

	// 1. Check for exact or conservative semantic duplicate to reinforce
	const duplicateMatch = findDuplicateSemanticCandidate(
		memory,
		candidates,
		scoreMap,
		user_id,
	);

	if (duplicateMatch) {
		const attemptReinforcement = async (
			targetDoc: StoredSemanticMemory,
			attemptNow: number,
		) => {
			const plan = computeReinforcedMemoryUpdate(
				targetDoc,
				memory,
				attemptNow,
				normalizedInteractionId,
			);

			if (plan.skipped || !plan.update) {
				return {
					status: "skipped" as const,
					reason: plan.reason || "reinforcement_skipped",
					plan,
					updatedDoc: null,
				};
			}

			const atomicFilter: Record<string, unknown> = {
				user_id: user_id,
				isActive: { $ne: false },
			};
			if (targetDoc._id !== undefined) {
				atomicFilter._id = targetDoc._id;
			} else if (targetDoc.vector_embed_id) {
				atomicFilter.vector_embed_id = targetDoc.vector_embed_id;
			}
			if (normalizedInteractionId) {
				atomicFilter.processedInteractionIds = { $ne: normalizedInteractionId };
			}
			if (
				typeof targetDoc.updatedAt === "number" &&
				Number.isFinite(targetDoc.updatedAt)
			) {
				atomicFilter.updatedAt = targetDoc.updatedAt;
			}

			const reinforcementInc =
				typeof targetDoc.reinforcementCount === "number" &&
				Number.isFinite(targetDoc.reinforcementCount) &&
				targetDoc.reinforcementCount >= 1
					? 1
					: 2;

			const atomicUpdate: Record<string, unknown> = {
				$set: {
					source: plan.update.source,
					statement: plan.update.statement,
					confidence: plan.update.confidence,
					stability: plan.update.stability,
					significance: plan.update.significance,
					topics: plan.update.topics,
					relatedEntities: plan.update.relatedEntities,
					updatedAt: plan.update.updatedAt,
					lastReinforcedAt: plan.update.lastReinforcedAt,
					isActive: true,
				},
				$inc: {
					reinforcementCount: reinforcementInc,
				},
			};

			if (normalizedInteractionId) {
				atomicUpdate.$push = {
					processedInteractionIds: {
						$each: [normalizedInteractionId],
						$slice: -MAX_PROCESSED_INTERACTION_IDS,
					},
				};
			}

			const updatedDoc = (await SemanticMemoryModel.findOneAndUpdate(
				atomicFilter,
				atomicUpdate,
				{ new: true },
			)) as StoredSemanticMemory | null;

			if (!updatedDoc) {
				return {
					status: "conflict" as const,
					reason: "atomic_precondition_failed",
					plan,
					updatedDoc: null,
				};
			}

			return {
				status: "updated" as const,
				reason: undefined,
				plan,
				updatedDoc,
			};
		};

		let targetDoc = duplicateMatch.candidate;
		let attempt = await attemptReinforcement(targetDoc, now);

		// One optimistic-concurrency retry if another write updated the same document concurrently
		if (attempt.status === "conflict") {
			const freshLookupFilter: Record<string, unknown> = {
				user_id: user_id,
				isActive: { $ne: false },
			};
			if (targetDoc._id !== undefined) {
				freshLookupFilter._id = targetDoc._id;
			} else if (targetDoc.vector_embed_id) {
				freshLookupFilter.vector_embed_id = targetDoc.vector_embed_id;
			}

			const freshDoc = (await SemanticMemoryModel.findOne(
				freshLookupFilter,
			).lean()) as StoredSemanticMemory | null;

			if (freshDoc) {
				targetDoc = freshDoc;
				const retryNow =
					typeof freshDoc.updatedAt === "number" &&
					Number.isFinite(freshDoc.updatedAt) &&
					now === freshDoc.updatedAt
						? freshDoc.updatedAt + 1
						: now;
				attempt = await attemptReinforcement(targetDoc, retryNow);
			}
		}

		if (attempt.status !== "updated" || !attempt.updatedDoc) {
			return {
				action: "skipped",
				reason: attempt.reason || "atomic_precondition_failed",
				memoryId: targetDoc._id,
				vectorId: targetDoc.vector_embed_id,
			};
		}

		// Reuse existing vector_embed_id and already-computed embedding without adding extra API calls
		if (attempt.plan.shouldRefreshVector && targetDoc.vector_embed_id) {
			try {
				await insertVector(
					vectorEmbed,
					"semantic_memories",
					targetDoc.vector_embed_id,
					{ userID: user_id, type: "semantic" },
				);
			} catch (refreshErr) {
				console.error(
					"Failed to refresh Qdrant vector during semantic reinforcement:",
					refreshErr,
				);
			}
		}

		return {
			action: "reinforced",
			memoryId: attempt.updatedDoc._id ?? targetDoc._id,
			vectorId: targetDoc.vector_embed_id,
		};
	}

	// 2. Identify conservative contradictions to soft-supersede after new memory persists
	const contradictedCandidates = findContradictedSemanticCandidates(
		memory,
		candidates,
		scoreMap,
		user_id,
	);

	// 3. Persist genuinely new memory (Qdrant first, then MongoDB, with explicit rollback reporting)
	const vectorID = crypto.randomUUID();
	const qdrant_payload: QdrantPayload = {
		userID: user_id,
		type: "semantic",
	};

	await insertVector(vectorEmbed, "semantic_memories", vectorID, qdrant_payload);

	let createdDoc: StoredSemanticMemory;
	try {
		createdDoc = (await SemanticMemoryModel.create({
			...memory,
			times_recalled: 0,
			createdAt: now,
			updatedAt: now,
			user_id: user_id,
			vector_embed_id: vectorID,
			reinforcementCount: 1,
			lastReinforcedAt: now,
			isActive: true,
			processedInteractionIds: normalizedInteractionId
				? [normalizedInteractionId]
				: [],
		})) as unknown as StoredSemanticMemory;
	} catch (mongoErr) {
		console.error(
			"MongoDB write failed for semantic memory; rolling back Qdrant vector:",
			mongoErr,
		);
		const rolledBack = await deleteVector("semantic_memories", vectorID);
		if (!rolledBack) {
			console.error(
				"Qdrant rollback failed for semantic memory; orphaned vector may remain:",
				{ vectorID, user_id },
			);
			const rollbackErr = new Error(
				`MongoDB write failed and Qdrant rollback failed for vector ${vectorID}`,
			) as Error & { cause?: unknown; rollbackFailed?: boolean };
			rollbackErr.cause = mongoErr;
			rollbackErr.rollbackFailed = true;
			throw rollbackErr;
		}
		throw mongoErr;
	}

	// 4. Soft-supersede contradicted records only after the replacement persisted cleanly
	const supersededIds: string[] = [];
	const supersedeFailures: string[] = [];
	const vectorCleanupFailures: string[] = [];
	const replacementRef =
		createdDoc?._id != null ? String(createdDoc._id) : vectorID;

	for (const contradicted of contradictedCandidates) {
		const supersedeFilter: Record<string, unknown> = {
			user_id: user_id,
			isActive: { $ne: false },
		};
		if (contradicted._id !== undefined) {
			supersedeFilter._id = contradicted._id;
		} else if (contradicted.vector_embed_id) {
			supersedeFilter.vector_embed_id = contradicted.vector_embed_id;
		} else {
			continue;
		}

		const candidateRef =
			contradicted._id != null
				? String(contradicted._id)
				: contradicted.vector_embed_id || "";

		let supersededDoc: unknown = null;
		try {
			supersededDoc = await SemanticMemoryModel.findOneAndUpdate(
				supersedeFilter,
				{
					$set: {
						isActive: false,
						supersededBy: replacementRef,
						updatedAt: now,
					},
				},
				{ new: true },
			);
		} catch (supersedeErr) {
			console.error(
				"Failed to soft-supersede contradicted semantic memory in MongoDB:",
				{ candidateRef, user_id, error: supersedeErr },
			);
			supersedeFailures.push(candidateRef);
			continue;
		}

		if (supersededDoc) {
			supersededIds.push(candidateRef);

			if (contradicted.vector_embed_id) {
				const deleted = await deleteVector(
					"semantic_memories",
					contradicted.vector_embed_id,
				);
				if (!deleted) {
					console.error(
						"Failed to delete superseded semantic memory vector from Qdrant:",
						{ vectorID: contradicted.vector_embed_id, user_id },
					);
					vectorCleanupFailures.push(contradicted.vector_embed_id);
				}
			}
		}
	}

	return {
		action: "created",
		memoryId: createdDoc?._id,
		vectorId: vectorID,
		supersededIds,
		supersedeFailures,
		vectorCleanupFailures,
	};
};

export const handleSemanticMemory = async (
	interaction: string,
	user_id: string,
	interactionId?: string,
) => {
	try {
		const semanticResult = await extractSemanticMemory(interaction);

		const parsed = semanticMemorySchema.safeParse(semanticResult);

		// if semantic results are valid we need to pass them through the filter that separates canonical truth
		if (semanticResult && parsed.success) {
			console.log("Extracted semantic memory ");
			const memory: SemanticMemory = {
				...parsed.data,
				memoryVersion: semanticResult.memoryVersion ?? 1,
			};

			// get relationship from db
			const relationshipState =
				(await RelationshipStateModel.findOne({
					user_id: user_id,
				})) || undefined;

			const isValid = evaluateBeliefTrust(memory, relationshipState, user_id);

			if (!isValid.allowed) {
				console.info("Semantic memory rejected by trust filter:", {
					trustScore: isValid.trustScore,
					reason: isValid.reason,
					flags: isValid.flags,
					source: memory.source,
					category: memory.category,
				});
				return;
			}

			await persistValidatedSemanticMemory(memory, user_id, interactionId);
		}
	} catch (err) {
		console.error(
			"Error while extracting and storing semantic memories : ",
			err,
		);
	}
};

const handleRelationshipMemory = async (
	interaction: string,
	user_id: string,
) => {
	try {
		// fetch and create old relationship state
		const oldState = await RelationshipStateModel.findOne({
			user_id: user_id,
		});

		const oldStateString = formRelationshipSate(oldState);

		const relationshipResult = await extractRelationshipMemory(
			interaction,
			oldStateString,
		);

		// check using zod validation if the json is valid , meets our needs
		const parsed = relationshipMemorySchema.safeParse(relationshipResult);

		if (relationshipResult && parsed.success) {
			console.log("Extracted relationship memory ");
			await RelationshipStateModel.findOneAndUpdate(
				{ user_id: user_id },
				{
					$set: {
						...relationshipResult,
						updatedAt: Date.now(),
						user_id: user_id,
					},
					$setOnInsert: { createdAt: Date.now() },
				},
				{ upsert: true, new: true },
			);
		}
	} catch (err) {
		console.error(
			"Error while storing and extracting relationship memory state : ",
			err,
		);
	}
};

const handleReflectionMemory = async (interaction: string, user_id: string) => {
	try {
		const reflectionResult = await extractReflectionMemory(interaction);

		const parsed = reflectiveMemorySchema.safeParse(reflectionResult);

		if (reflectionResult && parsed.success) {
			console.log("Extracted reflection memory ");

			await ReflectiveMemoryModel.create({
				...reflectionResult,
				updatedAt: Date.now(),
				user_id: user_id,
				createdAt: Date.now(),
			});
		}
	} catch (err) {
		console.error(
			"Error while extracting and storing reflection memory : ",
			err,
		);
	}
};

export const runCognition = async (
	interaction: string,
	user_id: string,
	interactionId?: string,
) => {
	try {
		// decide what type of memory it has to be
		const evaluated = await evaluateMemory(interaction);

		// console.log(evaluated);

		if (!evaluated || !evaluated.shouldCreateMemory) return;

		// let's make use of an async array for better aync orcestration, where we will identify async tasks that can take place, independently and group them together then use promise.all instead of await eveyrtime
		const cognitionTasks: Promise<any>[] = [];

		// work depending on type of memorry
		if (evaluated.memoryTypes.episodic) {
			cognitionTasks.push(handleEpisodicMemory(interaction, user_id));
		}

		if (evaluated.memoryTypes.semantic) {
			cognitionTasks.push(
				handleSemanticMemory(interaction, user_id, interactionId),
			);
		}

		// the following types are to be saved in db directly
		if (evaluated.memoryTypes.relationship) {
			cognitionTasks.push(handleRelationshipMemory(interaction, user_id));
		}

		if (evaluated.memoryTypes.reflectionCandidate) {
			cognitionTasks.push(handleReflectionMemory(interaction, user_id));
		}

		await Promise.all(cognitionTasks);
	} catch (err) {
		console.error("Error while running cognition pipeline : ", err);
	}
};
