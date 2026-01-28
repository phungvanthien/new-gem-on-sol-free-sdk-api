/**
 * Community Quality & Coordination Module V2 (10 points)
 * Uses Telegram Client API (MTProto) to analyze public Telegram channels/groups
 */

import { Connection, PublicKey } from "@solana/web3.js";
import { Config } from "../utils.js";

export interface CommunityQualityV2Result {
  score: number; // 0-10
  notes: string[];
  flags: string[];
  breakdown: {
    voiceChat: number;        // 0-3
    raiding: number;          // 0-3
    memeCulture: number;      // 0-2
    organicAdvocacy: number;  // 0-1
    pricePenalty: number;     // 0-1
  };
  verdict: "dead" | "artificial" | "organic_early" | "strong_social_momentum";
  telegramData?: {
    memberCount: number;
    messageCount: number;
    uniqueSenders: number;
    voiceChatSessions: number;
    messages: Array<{
      text: string;
      fromUserId: number;
      isAdmin: boolean;
      timestamp: number;
      hasMedia: boolean;
    }>;
  };
}

/**
 * Analyze community quality using Telegram MTProto Client API
 */
export async function analyzeCommunityQualityV2(
  connection: Connection,
  tokenMint: PublicKey,
  tokenName: string,
  tokenSymbol: string,
  poolCreationTime: number | null,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<CommunityQualityV2Result> {
  console.log(`🔍 [Community Quality V2] Starting analysis for ${tokenSymbol} (${tokenMint.toBase58().slice(0, 8)}...)`);
  
  const result: CommunityQualityV2Result = {
    score: 0,
    notes: [],
    flags: [],
    breakdown: {
      voiceChat: 0,
      raiding: 0,
      memeCulture: 0,
      organicAdvocacy: 0,
      pricePenalty: 0,
    },
    verdict: "dead",
  };

  try {
    // Try to get Telegram channel/group from token metadata or launch info
    // This would typically come from Bags API or token metadata
    const telegramUsername = await findTelegramChannel(tokenMint, tokenName, tokenSymbol);
    
    if (!telegramUsername) {
      result.notes.push("⚠️ Telegram channel not found (requires launch info or metadata)");
      result.notes.push("ℹ️ Community Quality score: 0/10 (no Telegram data available)");
      result.verdict = "dead";
      console.log(`⚠️ [Community Quality V2] No Telegram channel found for ${tokenSymbol} (${tokenMint.toBase58().slice(0, 8)}...)`);
      return result;
    }
    
    console.log(`🔍 [Community Quality V2] Found Telegram channel: ${telegramUsername} for ${tokenSymbol}`);

    // Fetch Telegram data using MTProto Client API
    const telegramData = await fetchTelegramDataMTProto(telegramUsername);
    
    if (!telegramData || telegramData.messages.length === 0) {
      result.notes.push("⚠️ No Telegram messages available (channel may be private or empty)");
      result.verdict = "dead";
      return result;
    }

    result.telegramData = telegramData;

    // [1] Voice Chat Activity (0-3 points)
    const voiceChatScore = checkVoiceChatActivity(telegramData.voiceChatSessions);
    result.breakdown.voiceChat = voiceChatScore.score;
    result.notes.push(voiceChatScore.reason);

    // [2] Raiding Coordination (0-3 points)
    const raidingScore = checkRaidingCoordination(telegramData.messages);
    result.breakdown.raiding = raidingScore.score;
    result.notes.push(raidingScore.reason);

    // [3] Meme Culture Strength (0-2 points)
    const memeScore = checkMemeCultureStrength(telegramData.messages);
    result.breakdown.memeCulture = memeScore.score;
    result.notes.push(memeScore.reason);

    // [4] Organic Holder Advocacy (0-1 point)
    const advocacyScore = checkOrganicHolderAdvocacy(telegramData.messages);
    result.breakdown.organicAdvocacy = advocacyScore.score;
    result.notes.push(advocacyScore.reason);

    // [5] Price-Only Chat Penalty (0-1 point)
    const pricePenaltyScore = checkPriceOnlyChatPenalty(telegramData.messages);
    result.breakdown.pricePenalty = pricePenaltyScore.score;
    result.notes.push(pricePenaltyScore.reason);

    // Calculate total score
    result.score = 
      result.breakdown.voiceChat +
      result.breakdown.raiding +
      result.breakdown.memeCulture +
      result.breakdown.organicAdvocacy +
      result.breakdown.pricePenalty;

    // Determine verdict
    if (result.score >= 8) {
      result.verdict = "strong_social_momentum";
      result.notes.push("✅ Strong cult vibe with active raids and daily voice chats");
    } else if (result.score >= 6) {
      result.verdict = "organic_early";
      result.notes.push("✅ Active community with good coordination");
    } else if (result.score >= 3) {
      result.verdict = "artificial";
      result.notes.push("⚠️ Weak community, mostly price-focused");
    } else {
      result.verdict = "dead";
      result.notes.push("❌ Mercenary community focused on price only");
    }

  } catch (error: any) {
    result.notes.push(`⚠️ Community quality analysis error: ${error?.message || 'Unknown'}`);
    result.verdict = "dead";
  }

  const minScore = Config.COMMUNITY_MIN_SCORE || 0;
  result.score = Math.max(result.score, minScore);
  result.score = Math.min(result.score, 10);
  return result;
}

export { findTelegramChannel, fetchTelegramDataMTProto };
/**
 * Find Telegram channel/group from token metadata
 * This would typically query Bags API or token metadata
 */
async function findTelegramChannel(
  tokenMint: PublicKey,
  tokenName: string,
  tokenSymbol: string
): Promise<string | null> {
  try {
    // Try Bags API first (if available)
    const bagsApiKey = process.env.BAGS_API_KEY;
    const bagsBaseUrl = process.env.BAGS_BASE_URL || 'https://public-api-v2.bags.fm';
    
    if (bagsApiKey) {
      try {
        // Try endpoint 1: /api/v1/token-launch/get?tokenMint=...
        let apiUrl = `${bagsBaseUrl}/api/v1/token-launch/get?tokenMint=${tokenMint.toBase58()}`;
        const response = await fetch(apiUrl, {
          headers: {
            'x-api-key': bagsApiKey,
            'Accept': 'application/json'
          },
          signal: AbortSignal.timeout(3000)
        });

        if (response.ok) {
          const data = await response.json();
          if (data.success && data.response) {
            const launchInfo = data.response.tokenLaunch || data.response;
            if (launchInfo.telegram) {
              // Extract username from Telegram URL
              // Formats: https://t.me/username, https://telegram.me/username, @username, username
              const tgUrl = launchInfo.telegram;
              const match = tgUrl.match(/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]+)|@?([a-zA-Z0-9_]+)/);
              if (match) {
                const username = match[1] || match[2];
                console.log(`✅ Found Telegram channel from Bags API: ${username}`);
                return username;
              }
            }
          }
        }
      } catch (e: any) {
        console.warn(`⚠️ Bags API lookup failed: ${e?.message || e}`);
      }
    }

    // TODO: Try token metadata URI (if available)
    // TODO: Try token name/symbol search (if needed)
    
    return null;
  } catch (error: any) {
    console.warn(`⚠️ findTelegramChannel error: ${error?.message || error}`);
    return null;
  }
}

/**
 * Fetch Telegram data using MTProto Client API
 * Uses gramjs (telegram library) to connect as a user account
 */
async function fetchTelegramDataMTProto(
  telegramUsername: string
): Promise<CommunityQualityV2Result['telegramData'] | null> {
  try {
    // Check if MTProto client is configured
    const apiId = process.env.TELEGRAM_API_ID;
    const apiHash = process.env.TELEGRAM_API_HASH;
    const phoneNumber = process.env.TELEGRAM_PHONE_NUMBER;
    
    if (!apiId || !apiHash || !phoneNumber) {
      console.warn("⚠️ Telegram MTProto credentials not configured (TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_PHONE_NUMBER)");
      return null;
    }

    // Try to import gramjs (telegram library)
    let TelegramClient: any;
    let StringSession: any;
    let Api: any;
    
    try {
      const telegram = await import('telegram');
      TelegramClient = telegram.TelegramClient;
      StringSession = telegram.StringSession;
      Api = telegram.Api;
    } catch (e: any) {
      console.warn("⚠️ gramjs (telegram) library not installed. Install with: npm install telegram");
      console.warn("⚠️ Or use: npm install gramjs");
      return null;
    }

    // Create session storage path
    const sessionPath = process.env.TELEGRAM_SESSION_PATH || './telegram_session';
    const fs = await import('fs');
    const path = await import('path');
    const sessionFile = path.join(sessionPath, `${phoneNumber}.session`);

    // Ensure session directory exists
    if (!fs.existsSync(sessionPath)) {
      fs.mkdirSync(sessionPath, { recursive: true });
    }

    // Load or create session
    let session: any;
    if (fs.existsSync(sessionFile)) {
      const sessionString = fs.readFileSync(sessionFile, 'utf-8');
      session = new StringSession(sessionString);
    } else {
      session = new StringSession('');
    }

    // Create client
    const client = new TelegramClient(session, parseInt(apiId), apiHash, {
      connectionRetries: 3,
    });

    // Connect and authenticate
    await client.connect();
    
    if (!(await client.checkAuthorization())) {
      // Need to authenticate
      try {
        const codeResult = await client.sendCode({ apiId: parseInt(apiId), apiHash }, phoneNumber);
        console.log(`📱 [Telegram MTProto] Verification code sent to ${phoneNumber}`);
        console.log(`📱 [Telegram MTProto] Phone code hash: ${codeResult.phoneCodeHash}`);
        console.log(`⚠️ [Telegram MTProto] Please check your phone for the authentication code`);
        console.log(`⚠️ [Telegram MTProto] To complete authentication, run the setup script or manually sign in`);
        console.log(`⚠️ [Telegram MTProto] Session file will be created at: ${sessionFile}`);
      } catch (e: any) {
        console.warn(`⚠️ [Telegram MTProto] Failed to send code: ${e?.message || e}`);
      }
      // For now, return null - user needs to authenticate first
      await client.disconnect();
      return null;
    }
    
    console.log(`✅ [Telegram MTProto] Authenticated successfully`);

    // Get entity (channel/group)
    const entity = await client.getEntity(telegramUsername);
    
    // Fetch messages (last 100 messages)
    const messages = await client.getMessages(entity, { limit: 100 });
    
    // Get participants/members count
    let memberCount = 0;
    let uniqueSenders = new Set<number>();
    let voiceChatSessions = 0;
    
    try {
      if (entity instanceof Api.Channel || entity instanceof Api.Chat) {
        const fullInfo = await client.getEntity(entity);
        memberCount = fullInfo.participantsCount || 0;
      }
    } catch (e) {
      // May not have permission to get participants
      console.warn(`⚠️ Could not get participant count: ${e}`);
    }

    // Process messages
    const processedMessages: Array<{
      text: string;
      fromUserId: number;
      isAdmin: boolean;
      timestamp: number;
      hasMedia: boolean;
    }> = [];

    for (const msg of messages) {
      if (!msg || !msg.message) continue;
      
      const senderId = msg.fromId?.userId?.toJSNumber() || msg.fromId?.toJSNumber() || 0;
      uniqueSenders.add(senderId);
      
      // Check if sender is admin (simplified - would need to check channel admins)
      const isAdmin = false; // TODO: Check admin status
      
      // Check for voice chat events
      if (msg.action instanceof Api.MessageActionChatJoinedByRequest || 
          msg.action instanceof Api.MessageActionChatCreate) {
        // Could indicate voice chat activity
      }

      processedMessages.push({
        text: msg.message || '',
        fromUserId: senderId,
        isAdmin,
        timestamp: msg.date ? msg.date.toJSNumber() : Date.now() / 1000,
        hasMedia: !!(msg.media && !(msg.media instanceof Api.MessageMediaEmpty)),
      });
    }

    // Save session
    const sessionString = client.session.save() as string;
    fs.writeFileSync(sessionFile, sessionString);

    await client.disconnect();

    return {
      memberCount,
      messageCount: processedMessages.length,
      uniqueSenders: uniqueSenders.size,
      voiceChatSessions, // TODO: Detect actual voice chat sessions
      messages: processedMessages,
    };

  } catch (error: any) {
    console.warn(`⚠️ MTProto fetch error: ${error?.message || error}`);
    if (error?.stack) console.warn(`Stack:`, error.stack);
    return null;
  }
}

/**
 * [1] Check Voice Chat Activity (0-3 points)
 */
function checkVoiceChatActivity(voiceChatSessions: number): { score: number; reason: string } {
  if (voiceChatSessions === 0) {
    return { score: 0, reason: "No voice chat detected" };
  }
  
  if (voiceChatSessions >= 7) {
    return { score: 3, reason: `Daily voice chat (${voiceChatSessions} sessions/week)` };
  }
  
  if (voiceChatSessions >= 2) {
    return { score: 2, reason: `Active voice chat (${voiceChatSessions} sessions/week)` };
  }
  
  return { score: 1, reason: `Voice chat exists but inactive (${voiceChatSessions} session/week)` };
}

/**
 * [2] Check Raiding Coordination (0-3 points)
 */
function checkRaidingCoordination(messages: Array<{ text: string; timestamp: number }>): { score: number; reason: string } {
  if (messages.length === 0) {
    return { score: 0, reason: "No messages to analyze" };
  }

  const raidKeywords = ['raid', 'shill', 'push', 'reply', 'engage', 'retweet', 'like', 'comment'];
  const twitterLinkPattern = /(twitter\.com|x\.com)/i;
  
  let raidMessageCount = 0;
  let raidWithLinks = 0;
  let uniqueRaiders = new Set<number>();

  for (const msg of messages) {
    const text = msg.text.toLowerCase();
    const hasRaidKeyword = raidKeywords.some(keyword => text.includes(keyword));
    const hasTwitterLink = twitterLinkPattern.test(msg.text);

    if (hasRaidKeyword) {
      raidMessageCount++;
      if (hasTwitterLink) {
        raidWithLinks++;
      }
    }
  }

  if (raidMessageCount === 0) {
    return { score: 0, reason: "No raid links or coordination messages" };
  }

  const raidRatio = raidMessageCount / messages.length;
  
  if (raidRatio > 0.1 && raidWithLinks >= 5) {
    return { score: 3, reason: `Frequent, scheduled raids (${raidWithLinks} with links)` };
  }
  
  if (raidRatio > 0.05 && raidWithLinks >= 2) {
    return { score: 2, reason: `Organized raids with timing (${raidWithLinks} with links)` };
  }
  
  return { score: 1, reason: `Occasional raid messages (${raidMessageCount} total)` };
}

/**
 * [3] Check Meme Culture Strength (0-2 points)
 */
function checkMemeCultureStrength(messages: Array<{ text: string; hasMedia: boolean }>): { score: number; reason: string } {
  if (messages.length === 0) {
    return { score: 0, reason: "No messages to analyze" };
  }

  const mediaMessages = messages.filter(m => m.hasMedia).length;
  const mediaRatio = mediaMessages / messages.length;
  
  // Check for repeated meme phrases (inside jokes)
  const phraseCounts = new Map<string, number>();
  for (const msg of messages) {
    const words = msg.text.toLowerCase().split(/\s+/);
    for (let i = 0; i < words.length - 1; i++) {
      const phrase = `${words[i]} ${words[i + 1]}`;
      phraseCounts.set(phrase, (phraseCounts.get(phrase) || 0) + 1);
    }
  }
  
  const repeatedPhrases = Array.from(phraseCounts.values()).filter(count => count >= 3).length;
  const hasMemePhrases = repeatedPhrases >= 2;

  if (mediaRatio > 0.2 && hasMemePhrases) {
    return { score: 2, reason: `Strong meme culture (${mediaRatio.toFixed(1)}% media, ${repeatedPhrases} repeated phrases)` };
  }
  
  if (mediaRatio > 0.1 || hasMemePhrases) {
    return { score: 1, reason: `Some memes but repetitive (${mediaRatio.toFixed(1)}% media)` };
  }
  
  return { score: 0, reason: "No memes or original content" };
}

/**
 * [4] Check Organic Holder Advocacy (0-1 point)
 */
function checkOrganicHolderAdvocacy(messages: Array<{ text: string; isAdmin: boolean; fromUserId: number }>): { score: number; reason: string } {
  if (messages.length === 0) {
    return { score: 0, reason: "No messages to analyze" };
  }

  const nonAdminMessages = messages.filter(m => !m.isAdmin);
  const promotionKeywords = ['join', 'invite', 'share', 'tell', 'spread'];
  
  let organicPromotions = 0;
  for (const msg of nonAdminMessages) {
    const text = msg.text.toLowerCase();
    if (promotionKeywords.some(keyword => text.includes(keyword))) {
      organicPromotions++;
    }
  }

  const promotionRatio = organicPromotions / nonAdminMessages.length;
  
  if (promotionRatio > 0.1) {
    return { score: 1, reason: `Non-admin users actively promote (${organicPromotions} organic promotions)` };
  }
  
  return { score: 0, reason: "Only admins/mods promote" };
}

/**
 * [5] Check Price-Only Chat Penalty (0-1 point)
 */
function checkPriceOnlyChatPenalty(messages: Array<{ text: string }>): { score: number; reason: string } {
  if (messages.length === 0) {
    return { score: 0, reason: "No messages to analyze" };
  }

  const priceKeywords = ['price', 'pump', 'moon', 'lambo', 'chart', 'buy', 'sell', '$', 'sol'];
  let priceMessageCount = 0;

  for (const msg of messages) {
    const text = msg.text.toLowerCase();
    if (priceKeywords.some(keyword => text.includes(keyword))) {
      priceMessageCount++;
    }
  }

  const priceRatio = priceMessageCount / messages.length;
  
  if (priceRatio < 0.4) {
    return { score: 1, reason: `Price talk < 40% (${(priceRatio * 100).toFixed(1)}%)` };
  }
  
  return { score: 0, reason: `Chat dominated by price talk (${(priceRatio * 100).toFixed(1)}%)` };
}
