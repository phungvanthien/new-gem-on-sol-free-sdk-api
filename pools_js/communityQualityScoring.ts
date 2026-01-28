import { Connection, PublicKey } from "@solana/web3.js";

export interface TelegramMessage {
  text: string;
  fromUserId: number;
  isAdmin: boolean;
  timestamp: number;
  hasMedia: boolean;
  mediaType?: 'image' | 'gif' | 'video' | 'voice';
}

export interface VoiceEvent {
  timestamp: number;
  duration: number;
  participantCount: number;
}

export interface TwitterRaidData {
  mentions: number;
  hashtags: string[];
  raidKeywords: number;
}

export interface CommunityScore {
  total: number;  // 0–10
  breakdown: {
    voiceChat: number;        // 0–3
    raiding: number;          // 0–3
    memeCulture: number;      // 0–2
    organicAdvocacy: number;  // 0–1
    pricePenalty: number;     // 0–1
  };
  verdict: string;
  reasoning: string[];
}

/**
 * Score community quality and coordination
 * Evaluates whether a token has a real "cult-like" community or a mercenary price-shilling group
 */
export async function scoreCommunityQuality(
  connection: Connection,
  tokenMint: PublicKey,
  tokenName: string,
  tokenSymbol: string,
  telegramMessages: TelegramMessage[] = [],
  telegramVoiceEvents: VoiceEvent[] = [],
  twitterMentions?: TwitterRaidData,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<CommunityScore> {
  const result: CommunityScore = {
    total: 0,
    breakdown: {
      voiceChat: 0,
      raiding: 0,
      memeCulture: 0,
      organicAdvocacy: 0,
      pricePenalty: 0,
    },
    verdict: "Unknown",
    reasoning: [],
  };

  try {
    // [1] Voice Chat Activity (0–3 points)
    try {
      const voiceChatScore = checkVoiceChatActivity(telegramVoiceEvents);
      result.breakdown.voiceChat = voiceChatScore.score;
      result.reasoning.push(voiceChatScore.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Voice chat check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Raiding Coordination (0–3 points)
    try {
      const raidingScore = checkRaidingCoordination(telegramMessages, twitterMentions);
      result.breakdown.raiding = raidingScore.score;
      result.reasoning.push(raidingScore.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Raiding coordination check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Meme Culture Strength (0–2 points)
    try {
      const memeScore = checkMemeCultureStrength(telegramMessages);
      result.breakdown.memeCulture = memeScore.score;
      result.reasoning.push(memeScore.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Meme culture check failed: ${e?.message || "Unknown"}`);
    }

    // [4] Organic Holder Advocacy (0–1 point)
    try {
      const advocacyScore = checkOrganicHolderAdvocacy(telegramMessages);
      result.breakdown.organicAdvocacy = advocacyScore.score;
      result.reasoning.push(advocacyScore.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Organic advocacy check failed: ${e?.message || "Unknown"}`);
    }

    // [5] Price-Only Chat Penalty (0–1 point)
    try {
      const pricePenaltyScore = checkPriceOnlyChatPenalty(telegramMessages);
      result.breakdown.pricePenalty = pricePenaltyScore.score;
      result.reasoning.push(pricePenaltyScore.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Price penalty check failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score
    result.total = 
      result.breakdown.voiceChat +
      result.breakdown.raiding +
      result.breakdown.memeCulture +
      result.breakdown.organicAdvocacy +
      result.breakdown.pricePenalty;

    // Determine verdict
    if (result.total >= 8) {
      result.verdict = "Strong cult vibe with active raids and daily voice chats";
    } else if (result.total >= 6) {
      result.verdict = "Active community with good coordination";
    } else if (result.total >= 4) {
      result.verdict = "Moderate community engagement";
    } else if (result.total >= 2) {
      result.verdict = "Weak community, mostly price-focused";
    } else {
      result.verdict = "Mercenary community focused on price only";
    }

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during community quality analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

/**
 * [1] Check Voice Chat Activity (0–3 points)
 */
function checkVoiceChatActivity(voiceEvents: VoiceEvent[]): { score: number; reason: string } {
  if (!voiceEvents || voiceEvents.length === 0) {
    return {
      score: 0,
      reason: "⚠️ Voice chat: No voice chat detected (requires Telegram API access)",
    };
  }

  // Count voice chat sessions in last 7 days
  const now = Date.now();
  const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
  const recentSessions = voiceEvents.filter(event => event.timestamp >= sevenDaysAgo);

  const sessionsPerWeek = recentSessions.length;

  let score = 0;
  let reason = "";

  if (sessionsPerWeek === 0) {
    score = 0;
    reason = "❌ Voice chat: No voice chat detected";
  } else if (sessionsPerWeek < 1) {
    score = 1;
    reason = `⚠️ Voice chat: Exists but inactive (${sessionsPerWeek} sessions/week)`;
  } else if (sessionsPerWeek < 2) {
    score = 2;
    reason = `✅ Voice chat: Active (${sessionsPerWeek} sessions/week)`;
  } else {
    score = 3;
    reason = `✅ Voice chat: Very active (${sessionsPerWeek} sessions/week, daily/near-daily)`;
  }

  return { score, reason };
}

/**
 * [2] Check Raiding Coordination (0–3 points)
 */
function checkRaidingCoordination(
  messages: TelegramMessage[],
  twitterMentions?: TwitterRaidData
): { score: number; reason: string } {
  if (!messages || messages.length === 0) {
    return {
      score: 0,
      reason: "⚠️ Raiding coordination: No messages to analyze (requires Telegram API access)",
    };
  }

  // Raid keywords
  const raidKeywords = ["raid", "shill", "push", "reply", "engage", "retweet", "like", "comment"];
  const twitterLinkPattern = /(https?:\/\/)?(www\.)?(twitter\.com|x\.com)/i;

  let raidMessageCount = 0;
  let raidWithTwitterLinks = 0;
  let uniqueUsersRaiding = new Set<number>();

  for (const msg of messages) {
    const textLower = msg.text.toLowerCase();
    const hasRaidKeyword = raidKeywords.some(keyword => textLower.includes(keyword));
    const hasTwitterLink = twitterLinkPattern.test(msg.text);

    if (hasRaidKeyword) {
      raidMessageCount++;
      uniqueUsersRaiding.add(msg.fromUserId);
      if (hasTwitterLink) {
        raidWithTwitterLinks++;
      }
    }
  }

  const totalMessages = messages.length;
  const raidRatio = totalMessages > 0 ? raidMessageCount / totalMessages : 0;
  const twitterLinkRatio = raidMessageCount > 0 ? raidWithTwitterLinks / raidMessageCount : 0;

  let score = 0;
  let reason = "";

  if (raidMessageCount === 0) {
    score = 0;
    reason = "❌ Raiding coordination: No raid links or coordination messages";
  } else if (raidRatio < 0.05) {
    score = 1;
    reason = `⚠️ Raiding coordination: Occasional raid messages (${raidMessageCount} messages)`;
  } else if (raidRatio < 0.15 || twitterLinkRatio < 0.3) {
    score = 2;
    reason = `✅ Raiding coordination: Organized raids (${raidMessageCount} messages, ${uniqueUsersRaiding.size} users)`;
  } else {
    score = 3;
    reason = `✅ Raiding coordination: Frequent, scheduled raids (${raidMessageCount} messages, ${uniqueUsersRaiding.size} users, ${twitterLinkRatio.toFixed(0)}% with Twitter links)`;
  }

  return { score, reason };
}

/**
 * [3] Check Meme Culture Strength (0–2 points)
 */
function checkMemeCultureStrength(messages: TelegramMessage[]): { score: number; reason: string } {
  if (!messages || messages.length === 0) {
    return {
      score: 0,
      reason: "⚠️ Meme culture: No messages to analyze (requires Telegram API access)",
    };
  }

  const totalMessages = messages.length;
  const mediaMessages = messages.filter(msg => msg.hasMedia && (msg.mediaType === 'image' || msg.mediaType === 'gif'));
  const mediaRatio = totalMessages > 0 ? mediaMessages.length / totalMessages : 0;

  // Check for repeated meme phrases (simplified - in production, use NLP)
  const commonMemePhrases = ["gm", "gn", "wagmi", "ngmi", "diamond hands", "to the moon", "based", "cope"];
  let memePhraseCount = 0;
  for (const msg of messages) {
    const textLower = msg.text.toLowerCase();
    if (commonMemePhrases.some(phrase => textLower.includes(phrase))) {
      memePhraseCount++;
    }
  }

  const memePhraseRatio = totalMessages > 0 ? memePhraseCount / totalMessages : 0;

  let score = 0;
  let reason = "";

  if (mediaRatio < 0.1 && memePhraseRatio < 0.05) {
    score = 0;
    reason = `❌ Meme culture: No memes or original content (${(mediaRatio * 100).toFixed(0)}% media, ${(memePhraseRatio * 100).toFixed(0)}% meme phrases)`;
  } else if (mediaRatio < 0.2 || memePhraseRatio < 0.1) {
    score = 1;
    reason = `⚠️ Meme culture: Some memes but low engagement (${(mediaRatio * 100).toFixed(0)}% media, ${(memePhraseRatio * 100).toFixed(0)}% meme phrases)`;
  } else {
    score = 2;
    reason = `✅ Meme culture: Strong meme culture (${(mediaRatio * 100).toFixed(0)}% media, ${(memePhraseRatio * 100).toFixed(0)}% meme phrases)`;
  }

  return { score, reason };
}

/**
 * [4] Check Organic Holder Advocacy (0–1 point)
 */
function checkOrganicHolderAdvocacy(messages: TelegramMessage[]): { score: number; reason: string } {
  if (!messages || messages.length === 0) {
    return {
      score: 0,
      reason: "⚠️ Organic advocacy: No messages to analyze (requires Telegram API access)",
    };
  }

  // Keywords indicating promotion/advocacy
  const advocacyKeywords = ["join", "hold", "buy", "support", "community", "team", "project"];
  const linkPattern = /https?:\/\/[^\s]+/;

  let nonAdminAdvocacyCount = 0;
  let totalAdvocacyCount = 0;

  for (const msg of messages) {
    const textLower = msg.text.toLowerCase();
    const hasAdvocacyKeyword = advocacyKeywords.some(keyword => textLower.includes(keyword));
    const hasLink = linkPattern.test(msg.text);

    if (hasAdvocacyKeyword || hasLink) {
      totalAdvocacyCount++;
      if (!msg.isAdmin) {
        nonAdminAdvocacyCount++;
      }
    }
  }

  const organicRatio = totalAdvocacyCount > 0 ? nonAdminAdvocacyCount / totalAdvocacyCount : 0;

  let score = 0;
  let reason = "";

  if (organicRatio < 0.3) {
    score = 0;
    reason = `❌ Organic advocacy: Only admins/mods promote (${(organicRatio * 100).toFixed(0)}% non-admin advocacy)`;
  } else {
    score = 1;
    reason = `✅ Organic advocacy: Non-admin users actively promote (${(organicRatio * 100).toFixed(0)}% non-admin advocacy)`;
  }

  return { score, reason };
}

/**
 * [5] Check Price-Only Chat Penalty (0–1 point)
 */
function checkPriceOnlyChatPenalty(messages: TelegramMessage[]): { score: number; reason: string } {
  if (!messages || messages.length === 0) {
    return {
      score: 0,
      reason: "⚠️ Price penalty: No messages to analyze (requires Telegram API access)",
    };
  }

  // Price-related keywords
  const priceKeywords = ["price", "pump", "moon", "when lambo", "chart", "ath", "dip", "buy the dip", "$", "usd", "sol"];
  
  let priceMessageCount = 0;
  const totalMessages = messages.length;

  for (const msg of messages) {
    const textLower = msg.text.toLowerCase();
    if (priceKeywords.some(keyword => textLower.includes(keyword))) {
      priceMessageCount++;
    }
  }

  const priceRatio = totalMessages > 0 ? priceMessageCount / totalMessages : 0;

  let score = 0;
  let reason = "";

  if (priceRatio > 0.6) {
    score = 0;
    reason = `❌ Price penalty: Chat dominated by price talk (${(priceRatio * 100).toFixed(0)}% price-related)`;
  } else {
    score = 1;
    reason = `✅ Price penalty: Price talk < 40% (${(priceRatio * 100).toFixed(0)}% price-related)`;
  }

  return { score, reason };
}
