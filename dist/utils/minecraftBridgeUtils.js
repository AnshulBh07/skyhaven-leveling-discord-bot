"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAchievementRuntimeStateSizes = exports.resetAchievementRuntimeState = exports.tryReserveAchievementCooldown = exports.isDuplicateAchievementMessage = exports.getLogicalChannelSpeaker = exports.sanitizeMinecraftDirectReply = exports.resolveMinecraftDirectMessage = exports.resolveMinecraftTranslationMessage = exports.parseMinecraftTranslationCommand = exports.isValidIso6391Code = exports.parseMinecraftAchievement = exports.parseRelayedPlayerChat = exports.buildMinecraftIdentity = exports.normalizeMinecraftPlayerName = exports.extractCleanPlayerName = exports.stripDiscordMarkdown = exports.TRANSLATION_USAGE_MESSAGE = void 0;
// Standard Java/Bedrock safe player name (optional leading '.' for Geyser/Bedrock)
const MINECRAFT_NAME_REGEX = /^\.?[a-zA-Z0-9_]{2,16}$/;
// Generic bridge / system display names that must never be treated as a player identity
const RESERVED_BRIDGE_NAMES = new Set([
    "minecraft",
    "server",
    "console",
    "bridge",
    "system",
    "bot",
    "webhook",
    "discord",
    "seraphina",
    "unknown",
    "admin",
    "mod",
    "announcement",
    "announcements",
]);
// Strip common optional leading rank tags like "[VIP] Steve" or "[Admin] [Mod] Steve"
const LEADING_RANK_TAG_REGEX = /^(?:\[[^\]\r\n]{1,24}\]\s*)+/;
// Canonical Minecraft advancement/achievement announcement patterns (achievements only)
const ACHIEVEMENT_PATTERNS = [
    {
        type: "advancement",
        regex: /^(.+?)\s+has made the advancement\s+\[([^\]\r\n]{1,120})\][.!]?$/i,
    },
    {
        type: "challenge",
        regex: /^(.+?)\s+has completed the challenge\s+\[([^\]\r\n]{1,120})\][.!]?$/i,
    },
    {
        type: "goal",
        regex: /^(.+?)\s+has reached the goal\s+\[([^\]\r\n]{1,120})\][.!]?$/i,
    },
    {
        type: "achievement",
        regex: /^(.+?)\s+has just earned the achievement\s+\[([^\]\r\n]{1,120})\][.!]?$/i,
    },
];
// Conservative relayed player-chat formats:
// 1. "<Steve> s! hello" or "**<Steve>** s! hello"
// 2. "**Steve:** s! hello" / "**Steve**: s! hello" / "Steve » s! hello"
const RELAYED_ANGLE_CHAT_REGEX = /^(?:[*_`~]*<([^>\r\n]{2,48})>[*_`~]*)\s+([\s\S]+)$/;
const RELAYED_COLON_CHAT_REGEX = /^(?:\*\*([^*\r\n]{2,48}?):\*\*|\*\*([^*\r\n]{2,48}?)\*\*\s*:|([^\s:\r\n]{2,48}?)\s*»)\s+([\s\S]+)$/;
exports.TRANSLATION_USAGE_MESSAGE = "Usage: tl! <language code> <text>";
// Official ISO 639-1 two-letter language codes
const ISO_639_1_CODES = new Set([
    "aa", "ab", "ae", "af", "ak", "am", "an", "ar", "as", "av", "ay", "az",
    "ba", "be", "bg", "bh", "bi", "bm", "bn", "bo", "br", "bs",
    "ca", "ce", "ch", "co", "cr", "cs", "cu", "cv", "cy",
    "da", "de", "dv", "dz",
    "ee", "el", "en", "eo", "es", "et", "eu",
    "fa", "ff", "fi", "fj", "fo", "fr", "fy",
    "ga", "gd", "gl", "gn", "gu", "gv",
    "ha", "he", "hi", "ho", "hr", "ht", "hu", "hy", "hz",
    "ia", "id", "ie", "ig", "ii", "ik", "io", "is", "it", "iu",
    "ja", "jv",
    "ka", "kg", "ki", "kj", "kk", "kl", "km", "kn", "ko", "kr", "ks", "ku", "kv", "kw", "ky",
    "la", "lb", "lg", "li", "ln", "lo", "lt", "lu", "lv",
    "mg", "mh", "mi", "mk", "ml", "mn", "mr", "ms", "mt", "my",
    "na", "nb", "nd", "ne", "ng", "nl", "nn", "no", "nr", "nv", "ny",
    "oc", "oj", "om", "or", "os",
    "pa", "pi", "pl", "ps", "pt",
    "qu",
    "rm", "rn", "ro", "ru", "rw",
    "sa", "sc", "sd", "se", "sg", "si", "sk", "sl", "sm", "sn", "so", "sq", "sr", "ss", "st", "su", "sv", "sw",
    "ta", "te", "tg", "th", "ti", "tk", "tl", "tn", "to", "tr", "ts", "tt", "tw", "ty",
    "ug", "uk", "ur", "uz",
    "ve", "vi", "vo",
    "wa", "wo",
    "xh",
    "yi", "yo",
    "za", "zh", "zu",
]);
const stripDiscordMarkdown = (raw) => {
    return raw
        .replace(/\\([*_`~<>|])/g, "$1")
        .replace(/__/g, "")
        .replace(/[*`~]/g, "")
        .trim();
};
exports.stripDiscordMarkdown = stripDiscordMarkdown;
const extractCleanPlayerName = (raw, botUsername, allowLeadingRankTag = true) => {
    if (typeof raw !== "string")
        return null;
    const stripped = (0, exports.stripDiscordMarkdown)(raw);
    const cleaned = allowLeadingRankTag
        ? stripped.replace(LEADING_RANK_TAG_REGEX, "").trim()
        : stripped.trim();
    if (!cleaned.length || !MINECRAFT_NAME_REGEX.test(cleaned)) {
        return null;
    }
    const normalizedName = cleaned.toLowerCase();
    if (RESERVED_BRIDGE_NAMES.has(normalizedName)) {
        return null;
    }
    if (botUsername && normalizedName === botUsername.trim().toLowerCase()) {
        return null;
    }
    return {
        displayName: cleaned,
        normalizedName,
    };
};
exports.extractCleanPlayerName = extractCleanPlayerName;
const normalizeMinecraftPlayerName = (raw, botUsername) => {
    const parsed = (0, exports.extractCleanPlayerName)(raw, botUsername);
    return parsed ? parsed.normalizedName : null;
};
exports.normalizeMinecraftPlayerName = normalizeMinecraftPlayerName;
const buildMinecraftIdentity = (guildId, normalizedPlayerName) => {
    return `mc:${guildId}:name:${normalizedPlayerName}`;
};
exports.buildMinecraftIdentity = buildMinecraftIdentity;
const parseRelayedPlayerChat = (content, botUsername) => {
    if (typeof content !== "string" || !content.trim().length) {
        return null;
    }
    const trimmed = content.trim();
    // Never treat an unprefixed s!/t! command as a relayed player header
    if (/^(?:s!|t!)/i.test(trimmed)) {
        return null;
    }
    const angleMatch = trimmed.match(RELAYED_ANGLE_CHAT_REGEX);
    if (angleMatch) {
        const candidate = (0, exports.extractCleanPlayerName)(angleMatch[1], botUsername);
        const messageText = angleMatch[2].trim();
        if (candidate && messageText.length > 0) {
            return {
                playerName: candidate.displayName,
                normalizedPlayerName: candidate.normalizedName,
                messageText,
            };
        }
        return null;
    }
    const colonMatch = trimmed.match(RELAYED_COLON_CHAT_REGEX);
    if (colonMatch) {
        const rawName = colonMatch[1] || colonMatch[2] || colonMatch[3];
        const messageText = colonMatch[4].trim();
        const candidate = (0, exports.extractCleanPlayerName)(rawName, botUsername);
        if (candidate && messageText.length > 0) {
            return {
                playerName: candidate.displayName,
                normalizedPlayerName: candidate.normalizedName,
                messageText,
            };
        }
    }
    return null;
};
exports.parseRelayedPlayerChat = parseRelayedPlayerChat;
const stripLeadingAchievementDecoration = (raw) => {
    // Strip optional leading non-word emoji/symbols (e.g. "🏆 " or "🏅 ")
    return (0, exports.stripDiscordMarkdown)(raw)
        .replace(/^[^\p{L}\p{N}.[]+/u, "")
        .trim();
};
const parseMinecraftAchievement = (message, botUsername) => {
    var _a;
    const candidates = [];
    if (typeof message.content === "string" && message.content.trim().length > 0) {
        candidates.push(message.content.trim());
    }
    if (Array.isArray(message.embeds) && message.embeds.length > 0) {
        const firstEmbed = message.embeds[0];
        if ((_a = firstEmbed === null || firstEmbed === void 0 ? void 0 : firstEmbed.author) === null || _a === void 0 ? void 0 : _a.name)
            candidates.push(firstEmbed.author.name);
        if (firstEmbed === null || firstEmbed === void 0 ? void 0 : firstEmbed.title)
            candidates.push(firstEmbed.title);
        if (firstEmbed === null || firstEmbed === void 0 ? void 0 : firstEmbed.description)
            candidates.push(firstEmbed.description);
    }
    for (const rawCandidate of candidates) {
        const trimmed = rawCandidate.trim();
        if (!trimmed.length)
            continue;
        // Never treat s!/t! commands or relayed player chat as an achievement
        if (/^(?:s!|t!)/i.test(trimmed))
            continue;
        if (RELAYED_ANGLE_CHAT_REGEX.test(trimmed))
            continue;
        if ((0, exports.parseRelayedPlayerChat)(trimmed, botUsername))
            continue;
        const firstLine = trimmed.split(/\r?\n/)[0].trim();
        const cleaned = stripLeadingAchievementDecoration(firstLine);
        if (!cleaned.length)
            continue;
        // Fail closed on bracket-prefixed lines (e.g. "[Steve] Alex has made the advancement [Fake]")
        if (cleaned.startsWith("["))
            continue;
        for (const { type, regex } of ACHIEVEMENT_PATTERNS) {
            const match = cleaned.match(regex);
            if (!match)
                continue;
            const player = (0, exports.extractCleanPlayerName)(match[1], botUsername, false);
            const achievementTitle = match[2].trim();
            if (!player || !achievementTitle.length) {
                continue;
            }
            return {
                playerName: player.displayName,
                normalizedPlayerName: player.normalizedName,
                achievementTitle,
                achievementType: type,
            };
        }
    }
    return null;
};
exports.parseMinecraftAchievement = parseMinecraftAchievement;
const resolveAuthorizedMinecraftPlayerMessage = (message, mcConfig, botUserId, botUsername) => {
    var _a, _b;
    if (!mcConfig || !mcConfig.enabled)
        return null;
    if (!((_a = message.guild) === null || _a === void 0 ? void 0 : _a.id) || !((_b = message.channel) === null || _b === void 0 ? void 0 : _b.id))
        return null;
    if (!mcConfig.channelID || message.channel.id !== mcConfig.channelID) {
        return null;
    }
    if (botUserId && message.author.id === botUserId) {
        return null;
    }
    const isConfiguredWebhook = Boolean(message.webhookId &&
        mcConfig.webhookID &&
        message.webhookId === mcConfig.webhookID);
    const isConfiguredBridgeBot = Boolean(!message.webhookId &&
        message.author.bot &&
        mcConfig.bridgeBotID &&
        message.author.id === mcConfig.bridgeBotID);
    if (!isConfiguredWebhook && !isConfiguredBridgeBot) {
        return null;
    }
    // Never let an achievement announcement enter direct player-command pipelines
    if ((0, exports.parseMinecraftAchievement)(message, botUsername)) {
        return null;
    }
    const rawContent = typeof message.content === "string" ? message.content.trim() : "";
    if (!rawContent.length)
        return null;
    // Case 1: Configured webhook (supports both shared-webhook "<Player> ..." and per-player webhook username)
    if (isConfiguredWebhook) {
        const relayed = (0, exports.parseRelayedPlayerChat)(rawContent, botUsername);
        if (relayed) {
            return {
                playerName: relayed.playerName,
                normalizedPlayerName: relayed.normalizedPlayerName,
                messageText: relayed.messageText,
                sourceType: "webhook",
            };
        }
        const player = (0, exports.extractCleanPlayerName)(message.author.username, botUsername);
        if (!player) {
            return null;
        }
        return {
            playerName: player.displayName,
            normalizedPlayerName: player.normalizedName,
            messageText: rawContent,
            sourceType: "webhook",
        };
    }
    // Case 2: Configured bridge bot (must be a demonstrably relayed player-chat message)
    const relayed = (0, exports.parseRelayedPlayerChat)(rawContent, botUsername);
    if (!relayed) {
        return null;
    }
    return {
        playerName: relayed.playerName,
        normalizedPlayerName: relayed.normalizedPlayerName,
        messageText: relayed.messageText,
        sourceType: "bridge_bot",
    };
};
const isValidIso6391Code = (code) => {
    return ISO_639_1_CODES.has(code.trim().toLowerCase());
};
exports.isValidIso6391Code = isValidIso6391Code;
const parseMinecraftTranslationCommand = (rawText) => {
    if (typeof rawText !== "string")
        return null;
    const trimmed = rawText.trim();
    if (!/^tl!/i.test(trimmed)) {
        return null;
    }
    const afterPrefix = trimmed.slice(3);
    // Empty "tl!" or missing whitespace separator after "tl!"
    if (!afterPrefix.length) {
        return {
            valid: false,
            reason: "missing_language_code",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    if (!/^\s/.test(afterPrefix)) {
        return {
            valid: false,
            reason: "invalid_language_code",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    const args = afterPrefix.trim();
    if (!args.length) {
        return {
            valid: false,
            reason: "missing_language_code",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    // Missing language code when quoted text appears immediately (e.g. tl! "Hello")
    if (args.startsWith('"')) {
        return {
            valid: false,
            reason: "missing_language_code",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    const firstSpaceIdx = args.search(/\s/);
    const rawLangCode = firstSpaceIdx === -1 ? args : args.slice(0, firstSpaceIdx);
    const normalizedLangCode = rawLangCode.toLowerCase();
    if (!/^[a-z]{2}$/.test(normalizedLangCode) || !ISO_639_1_CODES.has(normalizedLangCode)) {
        return {
            valid: false,
            reason: "invalid_language_code",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    if (firstSpaceIdx === -1) {
        return {
            valid: false,
            reason: "missing_text",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    const rawSource = args.slice(firstSpaceIdx).trim();
    if (!rawSource.length) {
        return {
            valid: false,
            reason: "missing_text",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    // Quoted text format: tl! id "Hello everyone!" (supports escaped \" inside quotes)
    if (rawSource.startsWith('"')) {
        let unescaped = "";
        let closingQuoteIdx = -1;
        for (let i = 1; i < rawSource.length; i++) {
            const ch = rawSource[i];
            if (ch === "\\" && i + 1 < rawSource.length) {
                const next = rawSource[i + 1];
                if (next === '"' || next === "\\") {
                    unescaped += next;
                    i++;
                    continue;
                }
            }
            if (ch === '"') {
                closingQuoteIdx = i;
                break;
            }
            unescaped += ch;
        }
        if (closingQuoteIdx === -1) {
            return {
                valid: false,
                reason: "malformed_quotes",
                usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
            };
        }
        const trailing = rawSource.slice(closingQuoteIdx + 1).trim();
        if (trailing.length > 0) {
            return {
                valid: false,
                reason: "malformed_quotes",
                usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
            };
        }
        const cleanedSource = unescaped.trim();
        if (!cleanedSource.length) {
            return {
                valid: false,
                reason: "empty_quoted_text",
                usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
            };
        }
        return {
            valid: true,
            targetLanguageCode: normalizedLangCode,
            sourceText: cleanedSource,
        };
    }
    // Unquoted text format: allow balanced quotation marks inside text, reject unmatched quotes
    let unescapedQuoteCount = 0;
    for (let i = 0; i < rawSource.length; i++) {
        if (rawSource[i] === "\\" && i + 1 < rawSource.length && rawSource[i + 1] === '"') {
            i++;
            continue;
        }
        if (rawSource[i] === '"') {
            unescapedQuoteCount++;
        }
    }
    if (unescapedQuoteCount % 2 !== 0) {
        return {
            valid: false,
            reason: "malformed_quotes",
            usageMessage: exports.TRANSLATION_USAGE_MESSAGE,
        };
    }
    return {
        valid: true,
        targetLanguageCode: normalizedLangCode,
        sourceText: rawSource,
    };
};
exports.parseMinecraftTranslationCommand = parseMinecraftTranslationCommand;
const resolveMinecraftTranslationMessage = (message, mcConfig, botUserId, botUsername) => {
    const authorized = resolveAuthorizedMinecraftPlayerMessage(message, mcConfig, botUserId, botUsername);
    if (!authorized) {
        return null;
    }
    const parsed = (0, exports.parseMinecraftTranslationCommand)(authorized.messageText);
    if (!parsed) {
        return null;
    }
    return Object.assign(Object.assign({}, parsed), { sourceType: authorized.sourceType });
};
exports.resolveMinecraftTranslationMessage = resolveMinecraftTranslationMessage;
const resolveMinecraftDirectMessage = (message, mcConfig, botUserId, botUsername) => {
    const authorized = resolveAuthorizedMinecraftPlayerMessage(message, mcConfig, botUserId, botUsername);
    if (!authorized || !/^s!/i.test(authorized.messageText)) {
        return null;
    }
    const userMsg = authorized.messageText.slice(2).trim();
    if (!userMsg.length) {
        return null;
    }
    return {
        actorId: (0, exports.buildMinecraftIdentity)(message.guild.id, authorized.normalizedPlayerName),
        speakerName: authorized.playerName,
        normalizedPlayerName: authorized.normalizedPlayerName,
        rawPrefixedContent: authorized.messageText,
        userMsg,
        sourceType: authorized.sourceType,
    };
};
exports.resolveMinecraftDirectMessage = resolveMinecraftDirectMessage;
const sanitizeMinecraftDirectReply = (reply) => {
    return reply.replace(/^(?:s!|t!)\s*/i, "").trim();
};
exports.sanitizeMinecraftDirectReply = sanitizeMinecraftDirectReply;
// ============================================================
// Channel deduplication & formatting helpers for shared webhook / bridge speakers
// ============================================================
const getLogicalChannelSpeaker = (msg, clientUserId) => {
    var _a;
    const rawContent = typeof msg.content === "string" ? msg.content : "";
    if (msg.author.id === clientUserId) {
        return {
            speakerKey: clientUserId,
            displayName: "Seraphina",
            normalizedContent: rawContent.trim(),
        };
    }
    // Webhook or bot relayed message: isolate speakers by player identity rather than shared webhook/bot ID
    if (msg.webhookId || msg.author.bot) {
        const relayed = (0, exports.parseRelayedPlayerChat)(rawContent);
        if (relayed) {
            const prefix = msg.webhookId ? `wh:${msg.webhookId}` : `bot:${msg.author.id}`;
            return {
                speakerKey: `${prefix}:${relayed.normalizedPlayerName}`,
                displayName: relayed.playerName,
                normalizedContent: relayed.messageText.replace(/^s!/i, "").trim(),
            };
        }
        if (msg.webhookId) {
            const player = (0, exports.extractCleanPlayerName)(msg.author.username);
            const rawName = (msg.author.username || "unknown").trim();
            return {
                speakerKey: `wh:${msg.webhookId}:${player ? player.normalizedName : `raw:${rawName.toLowerCase()}`}`,
                displayName: player ? player.displayName : rawName || "Unknown",
                normalizedContent: rawContent.replace(/^s!/i, "").trim(),
            };
        }
    }
    // Normal Discord human user (unchanged)
    return {
        speakerKey: msg.author.id,
        displayName: ((_a = msg.member) === null || _a === void 0 ? void 0 : _a.displayName) || msg.author.username || "Unknown",
        normalizedContent: rawContent.replace(/^s!/i, "").trim(),
    };
};
exports.getLogicalChannelSpeaker = getLogicalChannelSpeaker;
// ============================================================
// Bounded in-memory achievement duplicate & cooldown tracking
// ============================================================
const MAX_PROCESSED_ACHIEVEMENT_IDS = 500;
const ACHIEVEMENT_DEDUP_TTL_MS = 60 * 1000;
const MAX_GLOBAL_COOLDOWN_ENTRIES = 500;
const MAX_PLAYER_COOLDOWN_ENTRIES = 1000;
const processedAchievementIds = new Map();
const globalAchievementCooldowns = new Map();
const playerAchievementCooldowns = new Map();
const pruneBoundedMap = (map, maxSize, ttlMs, now = Date.now()) => {
    if (ttlMs !== undefined) {
        for (const [key, ts] of map.entries()) {
            if (now - ts >= ttlMs) {
                map.delete(key);
            }
        }
    }
    while (map.size > maxSize) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined)
            break;
        map.delete(oldestKey);
    }
};
const isDuplicateAchievementMessage = (messageId, now = Date.now()) => {
    if (!messageId)
        return false;
    pruneBoundedMap(processedAchievementIds, MAX_PROCESSED_ACHIEVEMENT_IDS, ACHIEVEMENT_DEDUP_TTL_MS, now);
    if (processedAchievementIds.has(messageId)) {
        return true;
    }
    processedAchievementIds.set(messageId, now);
    pruneBoundedMap(processedAchievementIds, MAX_PROCESSED_ACHIEVEMENT_IDS, undefined, now);
    return false;
};
exports.isDuplicateAchievementMessage = isDuplicateAchievementMessage;
const tryReserveAchievementCooldown = (guildId, normalizedPlayerName, globalCooldownSeconds, perPlayerCooldownSeconds, probability, now = Date.now(), rng = Math.random) => {
    const noop = () => { };
    const safeGlobalMs = Number.isFinite(globalCooldownSeconds) && globalCooldownSeconds > 0
        ? globalCooldownSeconds * 1000
        : 0;
    const safePlayerMs = Number.isFinite(perPlayerCooldownSeconds) && perPlayerCooldownSeconds > 0
        ? perPlayerCooldownSeconds * 1000
        : 0;
    const safeProbability = Number.isFinite(probability)
        ? Math.min(1, Math.max(0, probability))
        : 0;
    const prevGlobal = globalAchievementCooldowns.get(guildId);
    if (prevGlobal !== undefined && now - prevGlobal < safeGlobalMs) {
        return { allowed: false, reason: "global_cooldown", rollback: noop };
    }
    const playerKey = `${guildId}:${normalizedPlayerName}`;
    const prevPlayer = playerAchievementCooldowns.get(playerKey);
    if (prevPlayer !== undefined && now - prevPlayer < safePlayerMs) {
        return { allowed: false, reason: "player_cooldown", rollback: noop };
    }
    if (safeProbability <= 0 || rng() >= safeProbability) {
        return { allowed: false, reason: "probability_skipped", rollback: noop };
    }
    // Reserve synchronously BEFORE awaiting generation so concurrent events cannot bypass cooldowns
    globalAchievementCooldowns.set(guildId, now);
    pruneBoundedMap(globalAchievementCooldowns, MAX_GLOBAL_COOLDOWN_ENTRIES, undefined, now);
    playerAchievementCooldowns.set(playerKey, now);
    pruneBoundedMap(playerAchievementCooldowns, MAX_PLAYER_COOLDOWN_ENTRIES, undefined, now);
    let rolledBack = false;
    const rollback = () => {
        if (rolledBack)
            return;
        rolledBack = true;
        // Only restore if no newer reservation overwrote our timestamp
        if (globalAchievementCooldowns.get(guildId) === now) {
            if (prevGlobal === undefined) {
                globalAchievementCooldowns.delete(guildId);
            }
            else {
                globalAchievementCooldowns.set(guildId, prevGlobal);
            }
        }
        if (playerAchievementCooldowns.get(playerKey) === now) {
            if (prevPlayer === undefined) {
                playerAchievementCooldowns.delete(playerKey);
            }
            else {
                playerAchievementCooldowns.set(playerKey, prevPlayer);
            }
        }
    };
    return { allowed: true, rollback };
};
exports.tryReserveAchievementCooldown = tryReserveAchievementCooldown;
const resetAchievementRuntimeState = () => {
    processedAchievementIds.clear();
    globalAchievementCooldowns.clear();
    playerAchievementCooldowns.clear();
};
exports.resetAchievementRuntimeState = resetAchievementRuntimeState;
const getAchievementRuntimeStateSizes = () => ({
    processedIds: processedAchievementIds.size,
    globalCooldowns: globalAchievementCooldowns.size,
    playerCooldowns: playerAchievementCooldowns.size,
});
exports.getAchievementRuntimeStateSizes = getAchievementRuntimeStateSizes;
