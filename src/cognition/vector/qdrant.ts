import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";
import {
	IQdrantRetrieved,
	QdrantPayload,
} from "../utils/memoryArchitectureTypes";

const envFile = `.env.${process.env.NODE_ENV || "development"}`;

dotenv.config({ path: envFile });

export const qdrant = new QdrantClient({
	url: process.env.VECTOR_DB_URI!,
	apiKey: process.env.VECTOR_DB_KEY!,
	checkCompatibility: false,
});

export const VECTOR_SIZE = 768;

export const setupQdrant = async () => {
	try {
		const collections = await qdrant.getCollections();
		const existing = collections.collections.map((c) => c.name);

		if (!existing.includes("episodic_memories")) {
			await qdrant.createCollection("episodic_memories", {
				vectors: {
					size: VECTOR_SIZE,
					distance: "Cosine",
				},
			});

			await qdrant.createPayloadIndex("episodic_memories", {
				field_name: "userID",
				field_schema: "keyword",
			});
		}

		if (!existing.includes("semantic_memories")) {
			await qdrant.createCollection("semantic_memories", {
				vectors: {
					size: VECTOR_SIZE,
					distance: "Cosine",
				},
			});

			await qdrant.createPayloadIndex("semantic_memories", {
				field_name: "userID",
				field_schema: "keyword",
			});
		}
	} catch (err) {
		console.error("Error while setting up qdrant db : ", err);
	}
};

export const insertVector = async (
	embed: number[],
	collectionName: string,
	vectorID: string,
	payload: QdrantPayload,
) => {
	try {
		await qdrant.upsert(collectionName, {
			points: [{ id: vectorID, vector: embed, payload: payload }],
		});
	} catch (err) {
		console.error("Error while inserting in qdrant db : ", err);
		throw err;
	}
};

export const deleteVector = async (
	collectionName: string,
	vectorID: string,
): Promise<boolean> => {
	try {
		await qdrant.delete(collectionName, {
			points: [vectorID],
		});
		return true;
	} catch (err) {
		console.error("Error while deleting vector point from qdrant : ", err);
		return false;
	}
};

export const searchVector = async (
	embed: number[],
	user_id: string,
	collectionName: string,
): Promise<IQdrantRetrieved[]> => {
	try {
		const searchOptions: any = {
			vector: embed,
			limit: 15,
		};

		searchOptions.filter = {
			must: [{ key: "userID", match: { value: user_id } }],
		};

		const results = await qdrant.search(collectionName, searchOptions);

		return results
			? results.map((r) => ({
					id: String(r.id),
					score: Number(r.score),
					payload: {
						userID: String(r.payload?.userID),
						type: r.payload?.type as "episodic" | "semantic",
					},
				}))
			: [];
	} catch (err) {
		console.error("Error while searching in qdrant vector db : ", err);
		return [];
	}
};
