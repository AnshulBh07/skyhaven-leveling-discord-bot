"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const assert_1 = __importDefault(require("assert"));
const handleSeraphinaTalk_1 = require("../events/messageCreate/handleSeraphinaTalk");
const BOT_ID = "bot_seraphina_123";
const USER_A = "user_alice_456";
const USER_B = "user_bob_789";
console.log("Starting Deduplication Production Helper Tests...\n");
// --- Scenario 1: ChatMemory missing or empty ---
{
    const emptyMemory = [];
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_A, username: "Alice" }, content: "s! hello" },
        { id: "msg_2", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Greetings." },
        { id: "msg_3", author: { id: USER_A, username: "Alice" }, content: "s! new question" },
    ];
    const currentMsg = { id: "msg_3", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, emptyMemory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 1: Should retain both prior messages when memory is empty");
    assert_1.default.ok(context.includes("Alice : hello"), "Scenario 1: Context should include Alice's prior message");
    assert_1.default.ok(context.includes("Seraphina : Greetings."), "Scenario 1: Context should include Seraphina's prior reply");
    console.log("✓ Scenario 1 passed: ChatMemory missing or empty preserves all channel messages.");
}
// --- Scenario 2: Normal user/Seraphina exchange represented in both histories ---
{
    const now = Date.now();
    const memory = [
        { role: "user", content: "what is Skyhaven?", timeStamp: now - 3000 },
        { role: "model", content: "Skyhaven is our sanctuary.", timeStamp: now - 1000 },
    ];
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_A, username: "Alice" }, content: "s! what is Skyhaven?", createdTimestamp: now - 3200 },
        { id: "msg_2", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Skyhaven is our sanctuary.", createdTimestamp: now - 900 },
        { id: "msg_3", author: { id: USER_A, username: "Alice" }, content: "s! and who created it?", createdTimestamp: now },
    ];
    const currentMsg = { id: "msg_3", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 0, "Scenario 2: Both exchanged messages should be deduplicated");
    assert_1.default.strictEqual(context, "", "Scenario 2: Context should be empty string when all turns are in memory");
    console.log("✓ Scenario 2 passed: Normal exchange represented in both histories is cleanly deduplicated.");
}
// --- Scenario 3: Two distinct user messages containing the same short text, such as `ok` ---
{
    const now = Date.now();
    // ChatMemory only contains one "ok" exchange from 1 minute ago
    const memory = [
        { role: "user", content: "ok", timeStamp: now - 60000 },
        { role: "model", content: "Acknowledged.", timeStamp: now - 58000 },
    ];
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_A, username: "Alice" }, content: "s! ok", createdTimestamp: now - 60100 },
        { id: "msg_2", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Acknowledged.", createdTimestamp: now - 57900 },
        { id: "msg_3", author: { id: USER_B, username: "Bob" }, content: "Ready for raid?" },
        // Distinct second "ok" from Alice to Bob, sent 5 seconds ago
        { id: "msg_4", author: { id: USER_A, username: "Alice" }, content: "ok", createdTimestamp: now - 5000 },
        { id: "msg_5", author: { id: USER_A, username: "Alice" }, content: "s! let us begin", createdTimestamp: now },
    ];
    const currentMsg = { id: "msg_5", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 3: Should retain Bob's question and Alice's second 'ok'");
    assert_1.default.ok(context.includes("Bob : Ready for raid?"), "Scenario 3: Bob's message must be preserved");
    assert_1.default.ok(context.includes("Alice : ok"), "Scenario 3: Alice's distinct second 'ok' must be preserved");
    console.log("✓ Scenario 3 passed: Distinct user messages with identical short text ('ok') are preserved.");
}
// --- Scenario 4: Seraphina repeating a common response such as `Understood.` to different members ---
{
    const now = Date.now();
    // User A's ChatMemory contains one "Understood." response given to User A
    const memory = [
        { role: "user", content: "set my mood", timeStamp: now - 40000 },
        { role: "model", content: "Understood.", timeStamp: now - 38000 },
    ];
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_A, username: "Alice" }, content: "s! set my mood", createdTimestamp: now - 40100 },
        { id: "msg_2", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Understood.", createdTimestamp: now - 37900 },
        { id: "msg_3", author: { id: USER_B, username: "Bob" }, content: "s! check balance" },
        // Seraphina's response to Bob with identical text "Understood."
        { id: "msg_4", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Understood.", createdTimestamp: now - 10000 },
        { id: "msg_5", author: { id: USER_A, username: "Alice" }, content: "s! what next?", createdTimestamp: now },
    ];
    const currentMsg = { id: "msg_5", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 4: Should retain Bob's command and Seraphina's reply to Bob");
    assert_1.default.ok(context.includes("Bob : check balance"), "Scenario 4: Bob's query must be preserved");
    assert_1.default.ok(context.includes("Seraphina : Understood."), "Scenario 4: Seraphina's reply to Bob must be preserved");
    console.log("✓ Scenario 4 passed: Repeated common response ('Understood.') to different members is preserved.");
}
// --- Scenario 5: Same text appearing under different roles ---
{
    // ChatMemory has user saying "Hello"
    const memory = [
        { role: "user", content: "Hello", timeStamp: Date.now() - 20000 },
        { role: "model", content: "Welcome mortal.", timeStamp: Date.now() - 18000 },
    ];
    // Channel has Seraphina saying "Hello" to Bob
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_B, username: "Bob" }, content: "Hi bot" },
        { id: "msg_2", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "Hello" },
        { id: "msg_3", author: { id: USER_A, username: "Alice" }, content: "s! are you talking to him?" },
    ];
    const currentMsg = { id: "msg_3", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 5: Seraphina's 'Hello' should not match User's 'Hello' in memory");
    assert_1.default.ok(context.includes("Seraphina : Hello"), "Scenario 5: Seraphina's model message must be retained");
    console.log("✓ Scenario 5 passed: Same text under different roles does not collide.");
}
// --- Scenario 6: Messages from other guild members ---
{
    const memory = [];
    const recentMsgs = [
        { id: "msg_1", author: { id: USER_B, username: "Bob" }, member: { displayName: "Sir Bob" }, content: "Guild raid in 10 minutes!" },
        { id: "msg_2", author: { id: "user_carol_111", username: "Carol" }, content: "Count me in!" },
        { id: "msg_3", author: { id: USER_A, username: "Alice" }, content: "s! Can I join?" },
    ];
    const currentMsg = { id: "msg_3", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 6: All other member messages must be preserved");
    assert_1.default.ok(context.includes("Sir Bob : Guild raid in 10 minutes!"), "Scenario 6: Display name used when available");
    assert_1.default.ok(context.includes("Carol : Count me in!"), "Scenario 6: Username used when member is null");
    console.log("✓ Scenario 6 passed: Messages from other guild members are fully preserved.");
}
// --- Scenario 7: A referenced Discord reply already present in ChatMemory ---
{
    const now = Date.now();
    const memory = [
        { role: "user", content: "tell me a secret", timeStamp: now - 5000 },
        { role: "model", content: "The stars whisper secrets.", timeStamp: now - 3000 },
    ];
    const recentMsgs = [
        { id: "msg_secret", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "The stars whisper secrets.", createdTimestamp: now - 2900 },
        { id: "msg_reply", author: { id: USER_A, username: "Alice" }, content: "s! what secrets?", createdTimestamp: now },
    ];
    // Alice replies to msg_secret
    const currentMsg = {
        id: "msg_reply",
        author: { id: USER_A },
        reference: { messageId: "msg_secret" },
    };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    // msg_secret is already represented in ChatMemory (which is passed in chat.history).
    // It should NOT be duplicated in channelContext.
    assert_1.default.strictEqual(deduped.length, 0, "Scenario 7: Referenced message already in ChatMemory should be deduplicated");
    assert_1.default.strictEqual(context, "", "Scenario 7: Context should be empty");
    console.log("✓ Scenario 7 passed: Referenced message already present in ChatMemory is not duplicated.");
}
// --- Scenario 8: A referenced reply not otherwise represented in ChatMemory ---
{
    const memory = []; // Empty or message rolled off
    const recentMsgs = [
        { id: "msg_bob_build", author: { id: USER_B, username: "Bob" }, content: "Here is my 2H katana build guide." },
        { id: "msg_alice_ask", author: { id: USER_A, username: "Alice" }, content: "s! is this good?" },
    ];
    // Alice replies to Bob's build message
    const currentMsg = {
        id: "msg_alice_ask",
        author: { id: USER_A },
        reference: { messageId: "msg_bob_build" },
    };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    assert_1.default.strictEqual(deduped.length, 1, "Scenario 8: Referenced message not in memory must be retained");
    assert_1.default.ok(context.includes("Bob : Here is my 2H katana build guide."), "Scenario 8: Context must contain referenced message");
    console.log("✓ Scenario 8 passed: Referenced reply not in ChatMemory is preserved in channel context.");
}
// --- Scenario 9: Prefix normalization, including `s! ok` and whitespace ---
{
    const memory = [
        { role: "user", content: "ok", timeStamp: Date.now() - 5000 },
    ];
    const recentMsgs = [
        // Various prefix and whitespace formatting
        { id: "msg_1", author: { id: USER_A, username: "Alice" }, content: "S!   ok   ", createdTimestamp: Date.now() - 4900 },
        { id: "msg_2", author: { id: USER_A, username: "Alice" }, content: "s! next" },
    ];
    const currentMsg = { id: "msg_2", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    assert_1.default.strictEqual(deduped.length, 0, "Scenario 9: 'S!   ok   ' should normalize to 'ok' and match memory");
    // Test formatting spacing
    const testMsgs = [
        { id: "msg_a", author: { id: USER_A, username: "Alice" }, content: "s!   hello   " },
        { id: "msg_b", author: { id: USER_B, username: "Bob" }, content: "no prefix message" },
    ];
    const formatted = (0, handleSeraphinaTalk_1.formatChannelContext)(testMsgs, BOT_ID);
    assert_1.default.ok(formatted.includes("Alice : hello\n"), "Scenario 9: Formatted string must not have double space after colon");
    assert_1.default.ok(formatted.includes("Bob : no prefix message"), "Scenario 9: Formatted string for other member is clean");
    console.log("✓ Scenario 9 passed: Prefix normalization and spacing formatting verified.");
}
// --- Scenario 10: Chronological ordering and preservation of older or unique messages ---
{
    const now = Date.now();
    // ChatMemory has 1 turn
    const memory = [
        { role: "user", content: "turn 2 user", timeStamp: now - 10000 },
        { role: "model", content: "turn 2 reply", timeStamp: now - 8000 },
    ];
    // 5 messages in channel history in chronological order
    const recentMsgs = [
        { id: "msg_old", author: { id: USER_A, username: "Alice" }, content: "s! turn 1 older message outside memory", createdTimestamp: now - 50000 },
        { id: "msg_mem_u", author: { id: USER_A, username: "Alice" }, content: "s! turn 2 user", createdTimestamp: now - 10100 },
        { id: "msg_mem_m", author: { id: BOT_ID, bot: true, username: "Seraphina" }, content: "turn 2 reply", createdTimestamp: now - 7900 },
        { id: "msg_bob", author: { id: USER_B, username: "Bob" }, content: "Good morning all!", createdTimestamp: now - 3000 },
        { id: "msg_curr", author: { id: USER_A, username: "Alice" }, content: "s! turn 3 user", createdTimestamp: now },
    ];
    const currentMsg = { id: "msg_curr", author: { id: USER_A } };
    const deduped = (0, handleSeraphinaTalk_1.deduplicateChannelMessages)(recentMsgs, currentMsg, BOT_ID, memory);
    const context = (0, handleSeraphinaTalk_1.formatChannelContext)(deduped, BOT_ID);
    // Only turn 2 should be deduplicated; older message and Bob's message must be preserved in order
    assert_1.default.strictEqual(deduped.length, 2, "Scenario 10: Should retain older message and Bob's message");
    assert_1.default.strictEqual(deduped[0].id, "msg_old", "Scenario 10: First retained message must be msg_old");
    assert_1.default.strictEqual(deduped[1].id, "msg_bob", "Scenario 10: Second retained message must be msg_bob");
    const expectedContext = "Alice : turn 1 older message outside memory\nBob : Good morning all!";
    assert_1.default.strictEqual(context, expectedContext, "Scenario 10: Formatted context must match exact chronological order");
    console.log("✓ Scenario 10 passed: Chronological ordering and preservation of unique/older messages verified.");
}
console.log("\nAll 10 Deduplication Test Scenarios Passed Successfully!");
