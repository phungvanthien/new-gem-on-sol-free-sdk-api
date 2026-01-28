import { Connection, PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export interface MemeStrengthResult {
  meme_strength_score: number;  // 0–12 (consolidated from 20)
  sub_scores: {
    launch_source: number;      // 0–3 (increased from 2)
    narrative_fit: number;      // 0–5 (increased from 3)
    early_viral_signals: number; // 0–4 (new, consolidated from holder_growth, buyer_velocity, tx_density, telegram)
  };
  verdict: string;
  confidence: "low" | "medium" | "high";
  reasoning: string[];
}

/**
 * Analyze token for meme strength and narrative timing
 * Returns score 0-12 (consolidated), sub-scores, verdict, and confidence
 * Note: Holder growth, buyer velocity, tx density, and telegram activity are now in Early Traction/Community Quality
 */
export async function analyzeMemeStrength(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  source: string,
  poolCreationTime: number | null,
  tokenName: string,
  tokenSymbol: string,
  rpcLimiter?: { run: <T>(fn: () => Promise<T>) => Promise<T> }
): Promise<MemeStrengthResult> {
  const result: MemeStrengthResult = {
    meme_strength_score: 0,
    sub_scores: {
      launch_source: 0,
      narrative_fit: 0,
      early_viral_signals: 0,
    },
    verdict: "Weak or non-meme",
    confidence: "low",
    reasoning: [],
  };

  const runRpc = rpcLimiter?.run || ((fn: () => Promise<any>) => fn());

  try {
    // [1] Meme-Native Launch Source (0–3 points) - increased from 2
    try {
      const launchSource = checkMemeNativeLaunchSource(source);
      result.sub_scores.launch_source = launchSource.score;
      result.reasoning.push(launchSource.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Launch source check failed: ${e?.message || "Unknown"}`);
    }

    // [2] Name / Symbol Narrative Fit (0–5 points) - increased from 3
    try {
      const narrativeFit = checkNarrativeFit(tokenName, tokenSymbol);
      result.sub_scores.narrative_fit = narrativeFit.score;
      result.reasoning.push(narrativeFit.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Narrative fit check failed: ${e?.message || "Unknown"}`);
    }

    // [3] Early Viral Signals (0–4 points) - new consolidated metric
    try {
      const viralSignals = await checkEarlyViralSignals(
        connection,
        tokenMint,
        poolAddress,
        poolCreationTime,
        tokenName,
        tokenSymbol,
        runRpc
      );
      result.sub_scores.early_viral_signals = viralSignals.score;
      result.reasoning.push(viralSignals.reason);
    } catch (e: any) {
      result.reasoning.push(`⚠️ Early viral signals check failed: ${e?.message || "Unknown"}`);
    }

    // Calculate total score (max 12 points)
    result.meme_strength_score = 
      result.sub_scores.launch_source +
      result.sub_scores.narrative_fit +
      result.sub_scores.early_viral_signals;

    // Determine verdict (adjusted for max 12)
    if (result.meme_strength_score >= 9) {
      result.verdict = "Strong meme momentum";
    } else if (result.meme_strength_score >= 6) {
      result.verdict = "Speculative meme";
    } else {
      result.verdict = "Weak or non-meme";
    }

    // Determine confidence
    const maxScores = [3, 5, 4];
    const subScoreKeys: (keyof typeof result.sub_scores)[] = [
      'launch_source', 'narrative_fit', 'early_viral_signals'
    ];
    let highScoreCount = 0;
    
    for (let i = 0; i < subScoreKeys.length; i++) {
      const key = subScoreKeys[i];
      const maxScore = maxScores[i];
      if (result.sub_scores[key] > maxScore * 0.5) {
        highScoreCount++;
      }
    }

    if (highScoreCount >= 2) {
      result.confidence = "high";
    } else if (highScoreCount >= 1) {
      result.confidence = "medium";
    } else {
      result.confidence = "low";
    }

  } catch (error: any) {
    result.reasoning.push(`⚠️ Error during analysis: ${error?.message || "Unknown error"}`);
  }

  return result;
}

// Removed: checkHolderGrowthVelocity, checkUniqueBuyerVelocity, checkTransactionDensity
// These are now consolidated into Early Traction module

/**
 * [1] Check meme-native launch source (0–3 points, increased from 2)
 */
function checkMemeNativeLaunchSource(source: string): { score: number; reason: string } {
  const memeNativeSources = [
    'pumpfun',
    'pumpswap',
    'bags',
    'moonshot',
    'heaven',
    'sugar',
    'boop_fun'
  ];

  const sourceLower = source.toLowerCase();
  const isMemeNative = memeNativeSources.some(meme => sourceLower.includes(meme));

  if (isMemeNative) {
    return { 
      score: 3, 
      reason: `✅ Launch source: ${source} (meme-native platform)` 
    };
  } else {
    return { 
      score: 0, 
      reason: `❌ Launch source: ${source} (standard AMM/unknown)` 
    };
  }
}

/**
 * [2] Check narrative fit (0–5 points, increased from 3)
 */
function checkNarrativeFit(name: string, symbol: string): { score: number; reason: string } {
  const nameLower = (name || "").toLowerCase();
  const symbolLower = (symbol || "").toLowerCase();
  const combined = `${nameLower} ${symbolLower}`;

  // AI memes keywords
  const aiKeywords = ['ai', 'gpt', 'chatgpt', 'claude', 'gemini', 'neural', 'llm', 'model', 'bot', 'robot', 'cyber', 'tech'];
  
  // PolitiFi / election keywords
  const politifiKeywords = ['trump', 'biden', 'president', 'election', 'vote', 'democrat', 'republican', 'senate', 'congress', 'political'];
  
  // Animal memes
  const animalKeywords = ['dog', 'cat', 'frog', 'bird', 'pepe', 'doge', 'shib', 'floki', 'wojak', 'chad', 'monke', 'ape', 'bull', 'bear'];
  
  // Internet slang / cultural references
  const slangKeywords = ['moon', 'rocket', 'gem', 'diamond', 'hands', 'hodl', 'wen', 'ngmi', 'wagmi', 'gm', 'gn', 'based', 'cope', 'degen', 'chad', 'virgin', 'meme', 'viral', 'trend'];

  let matchCount = 0;
  let matchedCategories: string[] = [];

  // Check AI
  if (aiKeywords.some(kw => combined.includes(kw))) {
    matchCount++;
    matchedCategories.push('AI');
  }

  // Check PolitiFi
  if (politifiKeywords.some(kw => combined.includes(kw))) {
    matchCount++;
    matchedCategories.push('PolitiFi');
  }

  // Check Animal
  if (animalKeywords.some(kw => combined.includes(kw))) {
    matchCount++;
    matchedCategories.push('Animal');
  }

  // Check Slang
  if (slangKeywords.some(kw => combined.includes(kw))) {
    matchCount++;
    matchedCategories.push('Slang/Cultural');
  }

  let score = 0;
  let reason = "";

  if (matchCount === 0) {
    score = 0;
    reason = `❌ Narrative fit: Generic/random name (${name || symbol || "N/A"})`;
  } else if (matchCount === 1) {
    score = 2;
    reason = `⚠️ Narrative fit: Weak alignment (${matchedCategories.join(', ')})`;
  } else if (matchCount === 2) {
    score = 4;
    reason = `✅ Narrative fit: Good alignment (${matchedCategories.join(', ')})`;
  } else {
    score = 5;
    reason = `✅ Narrative fit: Strong meme narrative (${matchedCategories.join(', ')})`;
  }

  return { score, reason };
}

/**
 * [3] Check early viral signals (0–4 points) - consolidated metric
 * Combines signals from holder growth, buyer velocity, tx density, and telegram activity
 * (These are now primarily in Early Traction and Community Quality, but we check for early meme signals here)
 */
async function checkEarlyViralSignals(
  connection: Connection,
  tokenMint: PublicKey,
  poolAddress: PublicKey | null,
  poolCreationTime: number | null,
  tokenName: string,
  tokenSymbol: string,
  runRpc: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<{ score: number; reason: string }> {
  if (!poolCreationTime) {
    return { score: 0, reason: "⚠️ Pool creation time unknown" };
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const poolAge = now - poolCreationTime;
    
    if (poolAge < 300) {
      return { score: 0, reason: "⚠️ Pool too new (less than 5 minutes)" };
    }

    // Quick check for early activity signals
    const tokenAccounts = await runRpc(() =>
      connection.getTokenLargestAccounts(tokenMint, "confirmed")
    );
    const currentCount = tokenAccounts.value.length;
    const holdersPerMinute = currentCount / (poolAge / 60);

    // Score based on early viral potential
    let score = 0;
    let reason = "";

    if (holdersPerMinute > 2 && currentCount > 20) {
      score = 4;
      reason = `✅ Early viral signals: Strong early adoption (${currentCount} holders, ${holdersPerMinute.toFixed(2)}/min)`;
    } else if (holdersPerMinute > 1 && currentCount > 10) {
      score = 2;
      reason = `⚠️ Early viral signals: Moderate early adoption (${currentCount} holders, ${holdersPerMinute.toFixed(2)}/min)`;
    } else {
      score = 0;
      reason = `❌ Early viral signals: Weak early adoption (${currentCount} holders, ${holdersPerMinute.toFixed(2)}/min)`;
    }

    return { score, reason };
  } catch (e: any) {
    return { score: 0, reason: `⚠️ Error checking early viral signals: ${e?.message || "Unknown"}` };
  }
}
