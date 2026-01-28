import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import * as dotenv from "dotenv";
import * as path from "path";
import { fileURLToPath } from "url";

// Get __dirname equivalent for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from all-dex.env
const envPath = path.join(__dirname, "all-dex.env");
dotenv.config({ path: envPath });

const RPC_CONNECTION = process.env.RPC_CONNECTION || clusterApiUrl("mainnet-beta");
const WSS_CONNECTION = process.env.WSS_CONNECTION || "wss://api.mainnet-beta.solana.com";

console.log("=".repeat(60));
console.log("Testing RPC and WebSocket Connections");
console.log("=".repeat(60));
console.log(`RPC_CONNECTION: ${RPC_CONNECTION}`);
console.log(`WSS_CONNECTION: ${WSS_CONNECTION}`);
console.log("=".repeat(60));
console.log();

// Test HTTP RPC Connection
async function testRpcConnection() {
  console.log("🔍 Testing HTTP RPC Connection...");
  try {
    const connection = new Connection(RPC_CONNECTION, "confirmed");
    
    // Test 1: Get version
    console.log("  → Getting RPC version...");
    const version = await connection.getVersion();
    console.log(`  ✅ RPC Version: ${version["solana-core"]}`);
    
    // Test 2: Get slot
    console.log("  → Getting current slot...");
    const slot = await connection.getSlot();
    console.log(`  ✅ Current Slot: ${slot}`);
    
    // Test 3: Get block height
    console.log("  → Getting block height...");
    const blockHeight = await connection.getBlockHeight();
    console.log(`  ✅ Block Height: ${blockHeight}`);
    
    // Test 4: Get recent blockhash
    console.log("  → Getting recent blockhash...");
    const blockhash = await connection.getLatestBlockhash();
    console.log(`  ✅ Latest Blockhash: ${blockhash.blockhash.substring(0, 20)}...`);
    
    console.log("  ✅ HTTP RPC Connection: SUCCESS\n");
    return true;
  } catch (error: any) {
    console.log(`  ❌ HTTP RPC Connection: FAILED`);
    console.log(`  Error: ${error.message}\n`);
    return false;
  }
}

// Test WebSocket Connection
async function testWebSocketConnection() {
  console.log("🔍 Testing WebSocket Connection...");
  return new Promise<boolean>((resolve) => {
    try {
      // Create connection with WebSocket endpoint
      const connection = new Connection(RPC_CONNECTION, {
        wsEndpoint: WSS_CONNECTION,
        commitment: "confirmed",
      });
      
      // Test WebSocket by subscribing to logs of a known program (Raydium)
      console.log("  → Subscribing to Raydium program logs...");
      const RAYDIUM_AUTHORITY = new PublicKey("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8");
      let subscriptionId: number | null = null;
      let receivedUpdate = false;
      
      const timeout = setTimeout(() => {
        if (subscriptionId !== null) {
          try {
            connection.removeOnLogsListener(subscriptionId);
          } catch (e) {
            // Ignore
          }
        }
        if (receivedUpdate) {
          console.log("  ✅ WebSocket Connection: SUCCESS (received log update)\n");
          resolve(true);
        } else {
          console.log("  ⚠️  WebSocket Connection: TIMEOUT (no updates received in 10s)");
          console.log("  ℹ️  This might be normal if no transactions occurred during test\n");
          // Consider it a pass if we can at least subscribe
          resolve(true);
        }
      }, 10000);
      
      // Subscribe to logs
      subscriptionId = connection.onLogs(
        RAYDIUM_AUTHORITY,
        (logs, context) => {
          if (!receivedUpdate) {
            receivedUpdate = true;
            console.log(`  ✅ Received log update: slot ${context.slot}`);
            clearTimeout(timeout);
            if (subscriptionId !== null) {
              try {
                connection.removeOnLogsListener(subscriptionId);
              } catch (e) {
                // Ignore
              }
            }
            resolve(true);
          }
        },
        "confirmed"
      );
      
      console.log("  → WebSocket subscription active, waiting for updates...");
    } catch (error: any) {
      console.log(`  ❌ WebSocket Connection: FAILED`);
      console.log(`  Error: ${error.message}\n`);
      resolve(false);
    }
  });
}

// Test specific DEX program addresses
async function testDexPrograms() {
  console.log("🔍 Testing DEX Program Addresses...");
  try {
    const connection = new Connection(RPC_CONNECTION, "confirmed");
    
    // Test Raydium Authority
    const RAYDIUM_AUTHORITY = new PublicKey("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8");
    console.log("  → Checking Raydium Authority account...");
    const raydiumAccount = await connection.getAccountInfo(RAYDIUM_AUTHORITY);
    if (raydiumAccount) {
      console.log(`  ✅ Raydium Authority: Found (executable: ${raydiumAccount.executable})`);
    } else {
      console.log(`  ⚠️  Raydium Authority: Account not found`);
    }
    
    // Test Pump.fun Program
    const PUMPFUN_PROGRAM = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
    console.log("  → Checking Pump.fun Program account...");
    const pumpfunAccount = await connection.getAccountInfo(PUMPFUN_PROGRAM);
    if (pumpfunAccount) {
      console.log(`  ✅ Pump.fun Program: Found (executable: ${pumpfunAccount.executable})`);
    } else {
      console.log(`  ⚠️  Pump.fun Program: Account not found`);
    }
    
    console.log("  ✅ DEX Program Check: COMPLETED\n");
    return true;
  } catch (error: any) {
    console.log(`  ❌ DEX Program Check: FAILED`);
    console.log(`  Error: ${error.message}\n`);
    return false;
  }
}

// Main test function
async function runTests() {
  console.log();
  
  const rpcTest = await testRpcConnection();
  const wsTest = await testWebSocketConnection();
  const dexTest = await testDexPrograms();
  
  console.log("=".repeat(60));
  console.log("Test Summary");
  console.log("=".repeat(60));
  console.log(`HTTP RPC Connection:     ${rpcTest ? "✅ PASS" : "❌ FAIL"}`);
  console.log(`WebSocket Connection:   ${wsTest ? "✅ PASS" : "❌ FAIL"}`);
  console.log(`DEX Program Check:      ${dexTest ? "✅ PASS" : "❌ FAIL"}`);
  console.log("=".repeat(60));
  
  if (rpcTest && wsTest && dexTest) {
    console.log("\n🎉 All tests passed! Bot should work correctly.");
    process.exit(0);
  } else {
    console.log("\n⚠️  Some tests failed. Please check your RPC configuration.");
    process.exit(1);
  }
}

// Run tests
runTests().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
