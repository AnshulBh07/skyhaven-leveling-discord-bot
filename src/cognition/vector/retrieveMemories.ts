import EpisodicMemoryModel from "../../models/cognition/episodicMemorySchema";
import ReflectiveMemoryModel from "../../models/cognition/reflectiveMemorySchema";
import RelationshipStateModel from "../../models/cognition/relationshipStateSchema";
import SemanticMemoryModel from "../../models/cognition/semanticMemorySchema";
import {
	IQdrantRetrieved,
	MappedEpisodicMemory,
	MappedSemanticMemory,
	StoredEpisodicMemory,
	StoredReflectionMemory,
	StoredRelationshipMemory,
	StoredSemanticMemory,
} from "../utils/memoryArchitectureTypes";
import { generateEmbedding } from "./generateEmbedding";
import { searchVector } from "./qdrant";

const clampUnit = (value: unknown, fallback = 0): number => {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return fallback;
	}
	if (value < 0) return 0;
	if (value > 1) return 1;
	return value;
};

const getRecencyScore = (timestamp: unknown, now: number): number => {
	if (
		typeof timestamp !== "number" ||
		!Number.isFinite(timestamp) ||
		timestamp <= 0
	) {
		return 0;
	}
	const ageMs = Math.max(0, now - timestamp);
	const ageDays = ageMs / (24 * 60 * 60 * 1000);
	// Smooth bounded decay with 30-day half-life so older memories stay retrievable
	return 1 / (1 + ageDays / 30);
};

const getSemanticSourceScore = (source: unknown): number => {
	switch (source) {
		case "repeated_pattern":
			return 1;
		case "direct_statement":
			return 0.6;
		case "inference":
		default:
			return 0;
	}
};

// Semantic weights (sum = 1.00):
// vectorScore (0.55) + confidence (0.18) + stability (0.12) + significance (0.10) + source (0.05)
// Emotional intensity is intentionally excluded from factual semantic scoring.
export const getSemanticScore = (
	memory: StoredSemanticMemory,
	vectorScore: number,
): number => {
	const relevance = clampUnit(vectorScore, 0);
	const confidence = clampUnit(memory.confidence, 0);
	const stability = clampUnit(memory.stability, 0);
	const significance = clampUnit(memory.significance, 0);
	const sourceScore = getSemanticSourceScore(memory.source);

	return (
		relevance * 0.55 +
		confidence * 0.18 +
		stability * 0.12 +
		significance * 0.1 +
		sourceScore * 0.05
	);
};

// Episodic weights (sum = 1.00):
// vectorScore (0.50) + significance (0.15) + emotionalIntensity (0.12)
// + recallStrength (0.08) + certainty (1 - uncertainty) (0.08) + recency (0.07)
export const getEpisodicScore = (
	memory: StoredEpisodicMemory,
	vectorScore: number,
	now: number = Date.now(),
): number => {
	const relevance = clampUnit(vectorScore, 0);
	const significance = clampUnit(memory.significance, 0);
	const emotionalIntensity = clampUnit(memory.emotionalIntensity, 0);
	const recallStrength = clampUnit(memory.recallStrength, 0);
	// Conservative 0.5 default when uncertainty is missing avoids artificially boosting or zeroing out
	const uncertainty = clampUnit(memory.uncertainty, 0.5);
	const recency = getRecencyScore(memory.createdAt, now);

	return (
		relevance * 0.5 +
		significance * 0.15 +
		emotionalIntensity * 0.12 +
		recallStrength * 0.08 +
		(1 - uncertainty) * 0.08 +
		recency * 0.07
	);
};

const getReflectionScore = (
	reflection: StoredReflectionMemory,
	now: number = Date.now(),
): number => {
	const confidence = clampUnit(reflection.confidence, 0);
	const recency = getRecencyScore(reflection.updatedAt ?? reflection.createdAt, now);

	return confidence * 0.6 + recency * 0.4;
};

export const getRelevantSemanticMemories = (
	memoryArr: StoredSemanticMemory[],
	scoreMap: Map<string, number>,
): MappedSemanticMemory[] => {
	const ranked = memoryArr.map((memory) => {
		const vectorScore = clampUnit(scoreMap.get(memory.vector_embed_id!), 0);

		return {
			...memory,
			vectorScore,
			finalScore: getSemanticScore(memory, vectorScore),
		};
	});

	ranked.sort((a, b) => {
		if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
		if (b.vectorScore !== a.vectorScore) return b.vectorScore - a.vectorScore;
		const aCreated = Number.isFinite(a.createdAt) ? a.createdAt : 0;
		const bCreated = Number.isFinite(b.createdAt) ? b.createdAt : 0;
		if (bCreated !== aCreated) return bCreated - aCreated;
		return (a.vector_embed_id || "").localeCompare(b.vector_embed_id || "");
	});

	return ranked.slice(0, 5);
};

export const getRelevantEpisodicMemories = (
	memoryArr: StoredEpisodicMemory[],
	scoreMap: Map<string, number>,
	now: number = Date.now(),
): MappedEpisodicMemory[] => {
	const ranked = memoryArr.map((memory) => {
		const vectorScore = clampUnit(scoreMap.get(memory.vector_embed_id!), 0);

		return {
			...memory,
			vectorScore,
			finalScore: getEpisodicScore(memory, vectorScore, now),
		};
	});

	ranked.sort((a, b) => {
		if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
		if (b.vectorScore !== a.vectorScore) return b.vectorScore - a.vectorScore;
		const aCreated = Number.isFinite(a.createdAt) ? a.createdAt : 0;
		const bCreated = Number.isFinite(b.createdAt) ? b.createdAt : 0;
		if (bCreated !== aCreated) return bCreated - aCreated;
		return (a.vector_embed_id || "").localeCompare(b.vector_embed_id || "");
	});

	return ranked.slice(0, 5);
};

export const formatSemanticMemoryEntry = (
	memory: StoredSemanticMemory,
): string => {
	const confidence = clampUnit(memory.confidence, 0);
	const isConfirmedSource =
		memory.source === "direct_statement" ||
		memory.source === "repeated_pattern";

	if (memory.source === "inference") {
		return confidence >= 0.7
			? `[Inferred] ${memory.statement}`
			: `[Inferred, Tentative] ${memory.statement}`;
	}

	if (isConfirmedSource && confidence >= 0.7) {
		return memory.statement;
	}

	return `[Tentative] ${memory.statement}`;
};

export const selectAndFormatReflections = (
	reflections: StoredReflectionMemory[],
	now: number = Date.now(),
): string => {
	if (!reflections.length) return "";

	const ranked = [...reflections]
		.map((reflection) => ({
			reflection,
			score: getReflectionScore(reflection, now),
		}))
		.sort((a, b) => {
			if (b.score !== a.score) return b.score - a.score;
			const aUpdated = Number.isFinite(a.reflection.updatedAt)
				? a.reflection.updatedAt
				: 0;
			const bUpdated = Number.isFinite(b.reflection.updatedAt)
				? b.reflection.updatedAt
				: 0;
			if (bUpdated !== aUpdated) return bUpdated - aUpdated;
			return (a.reflection.selfObservation || "").localeCompare(
				b.reflection.selfObservation || "",
			);
		})
		.slice(0, 3);

	return `
		## Personal Reflections

		${ranked
			.map(({ reflection }) => {
				const confidence = clampUnit(reflection.confidence, 0);
				const prefix = confidence >= 0.7 ? "" : "[Tentative] ";
				return `- ${prefix}${reflection.selfObservation}`;
			})
			.join("\n")}
		`;
};

const getRelatedQdrantMemories = async (
	vectorEmbed: number[],
	user_id: string,
	collectionName: string,
) => {
	try {
		// we should have a maximum of 15 results from qdrant query
		const qdrantResults = (await searchVector(
			vectorEmbed,
			user_id,
			collectionName,
		)) as IQdrantRetrieved[];

		const vectorIDs = qdrantResults.map((r) => r.id);

		if (vectorIDs.length === 0) {
			return "";
		}

		const scoreMap = new Map(qdrantResults.map((r) => [r.id, r.score]));

		let memoryContext = "";

		// now hit mongodb based on collection name
		if (collectionName === "episodic_memories") {
			const episodicMemories = (await EpisodicMemoryModel.find({
				user_id: user_id,
				vector_embed_id: { $in: vectorIDs },
			}).lean()) as StoredEpisodicMemory[];

			const topMemories = getRelevantEpisodicMemories(
				episodicMemories,
				scoreMap,
			);

			if (topMemories.length === 0) {
				return "";
			}

			memoryContext = `
				## Relevant Experiences

				${topMemories
					.map((memory) => `- ${memory.summary} (${memory.emotionalTone})`)
					.join("\n")}
				`;
		}

		if (collectionName === "semantic_memories") {
			const semanticMemories = (await SemanticMemoryModel.find({
				user_id: user_id,
				isActive: { $ne: false },
				vector_embed_id: { $in: vectorIDs },
			}).lean()) as StoredSemanticMemory[];

			const topMemories = getRelevantSemanticMemories(
				semanticMemories,
				scoreMap,
			);

			if (topMemories.length === 0) {
				return "";
			}

			memoryContext = `## Known Truths
            
            ${topMemories.map((memory) => formatSemanticMemoryEntry(memory)).join("\n---\n")}`;
		}

		return memoryContext;
	} catch (err) {
		console.error("Error while fetching related episodic memories : ", err);
		return "";
	}
};

const getRelationshipContext = async (user_id: string) => {
	try {
		const relationshipState = (await RelationshipStateModel.findOne({
			user_id: user_id,
		}).lean()) as StoredRelationshipMemory;

		if (!relationshipState) return "";

		return `
		## Relationship Context

		- Overall impression: ${relationshipState.overallImpression}

		- User traits:
		${relationshipState.perceivedTraits
			.slice(0, 5)
			.map((t) => `  • ${t}`)
			.join("\n")}

		- Communication style:
		${relationshipState.communicationPatterns
			.slice(0, 3)
			.map((t) => `  • ${t}`)
			.join("\n")}

		- Shared dynamics:
		${relationshipState.recurringDynamics
			.slice(0, 3)
			.map((t) => `  • ${t}`)
			.join("\n")}

		${
			relationshipState.insideJokes.length
				? `
		- Inside jokes:
		${relationshipState.insideJokes
			.slice(0, 3)
			.map((j) => `  • ${j}`)
			.join("\n")}
		`
				: ""
		}
		`;
	} catch (err) {
		console.error("Error while making relationship context : ", err);
		return "";
	}
};

const getReflectionContext = async (user_id: string) => {
	try {
		const reflectionMemories = (await ReflectiveMemoryModel.find({
			user_id: user_id,
		})
			.sort({ updatedAt: -1 })
			.limit(10)
			.lean()) as StoredReflectionMemory[];

		return selectAndFormatReflections(reflectionMemories);
	} catch (err) {
		console.error("Error while forming reflection context : ", err);
		return "";
	}
};

// here we will retrieve all related memory layers and form context for each
export const retriveRelatedMemories = async (
	interaction: string,
	user_id: string,
): Promise<string> => {
	try {
		// genereate vector embedding first we need a point that can be placed on scatter plot to find all the nearby plots
		const vectorEmbed = await generateEmbedding(interaction);

		if (!vectorEmbed.length) return "";

		// use promise.all() for parallel execution and add await so only proceeds after all resolved in porallel
		const [
			episodicContext,
			semanticContext,
			relationshipContext,
			reflectionContext,
		] = await Promise.all([
			getRelatedQdrantMemories(vectorEmbed, user_id, "episodic_memories"),
			getRelatedQdrantMemories(vectorEmbed, user_id, "semantic_memories"),
			getRelationshipContext(user_id),
			getReflectionContext(user_id),
		]);

		const retrievedMemories = [
			episodicContext,
			semanticContext,
			relationshipContext,
			reflectionContext,
		]
			.filter((section) => section.trim().length > 0)
			.join("\n");

		return retrievedMemories;
	} catch (err) {
		console.error("Error while retrieving related memories : ", err);
		return "";
	}
};
