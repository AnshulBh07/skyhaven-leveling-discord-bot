"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.appendChatMemoryTurn = exports.sanitizeChatHistory = exports.CHAT_MEMORY_MAX_HISTORY = void 0;
const chatMemorySchema_1 = __importDefault(require("../models/chatMemorySchema"));
exports.CHAT_MEMORY_MAX_HISTORY = 10;
const sanitizeChatHistory = (messages) => {
    if (!Array.isArray(messages) || messages.length === 0) {
        return [];
    }
    const sanitized = [];
    for (const msg of messages) {
        if (!msg)
            continue;
        const role = msg.role;
        if (role !== "user" && role !== "model")
            continue;
        if (typeof msg.content !== "string" || msg.content.trim().length === 0) {
            continue;
        }
        const text = msg.content;
        // Gemini chat history must start with a user turn
        if (sanitized.length === 0) {
            if (role !== "user")
                continue;
            sanitized.push({ role, text });
            continue;
        }
        const prev = sanitized[sanitized.length - 1];
        if (role === prev.role) {
            if (role === "user") {
                // Replace unpaired earlier user turn so the subsequent model turn pairs with the latest user message
                sanitized[sanitized.length - 1] = { role, text };
            }
            // Drop consecutive model turns (e.g., legacy orphaned Toram replies) to preserve the original reply
            continue;
        }
        sanitized.push({ role, text });
    }
    // Gemini chat history must end with a model turn before the next chat.sendMessage() user turn
    if (sanitized.length > 0 &&
        sanitized[sanitized.length - 1].role === "user") {
        sanitized.pop();
    }
    return sanitized.map((entry) => ({
        role: entry.role,
        parts: [{ text: entry.text }],
    }));
};
exports.sanitizeChatHistory = sanitizeChatHistory;
const appendChatMemoryTurn = (userID_1, userContent_1, modelContent_1, ...args_1) => __awaiter(void 0, [userID_1, userContent_1, modelContent_1, ...args_1], void 0, function* (userID, userContent, modelContent, userTimeStamp = Date.now(), modelTimeStamp = Date.now(), maxHistory = exports.CHAT_MEMORY_MAX_HISTORY) {
    if (typeof userContent !== "string" ||
        userContent.trim().length === 0 ||
        typeof modelContent !== "string" ||
        modelContent.trim().length === 0) {
        return null;
    }
    const safeModelTimeStamp = Math.max(modelTimeStamp, userTimeStamp);
    const update = {
        $push: {
            messages: {
                $each: [
                    {
                        role: "user",
                        content: userContent,
                        timeStamp: userTimeStamp,
                    },
                    {
                        role: "model",
                        content: modelContent,
                        timeStamp: safeModelTimeStamp,
                    },
                ],
                $slice: -maxHistory,
            },
        },
    };
    try {
        return yield chatMemorySchema_1.default.findOneAndUpdate({ userID: userID }, update, { upsert: true, new: true });
    }
    catch (err) {
        // Retry once without upsert if two first-time writes raced on a unique userID index
        if ((err === null || err === void 0 ? void 0 : err.code) === 11000) {
            return yield chatMemorySchema_1.default.findOneAndUpdate({ userID: userID }, update, { new: true });
        }
        throw err;
    }
});
exports.appendChatMemoryTurn = appendChatMemoryTurn;
