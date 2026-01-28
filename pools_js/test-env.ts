import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Test loading .env file
const envPath = path.join(__dirname, ".env");
console.log("Looking for .env at:", envPath);
console.log("File exists:", fs.existsSync(envPath));

dotenv.config({
  path: envPath,
  override: true,
});

console.log("\nEnvironment variables:");
console.log("BOT_TOKEN:", process.env.BOT_TOKEN ? `${process.env.BOT_TOKEN.substring(0, 20)}...` : "NOT SET");
console.log("CHANNEL_ID:", process.env.CHANNEL_ID || "NOT SET");
console.log("RPC_CONNECTION:", process.env.RPC_CONNECTION || "NOT SET");

if (!process.env.BOT_TOKEN || !process.env.CHANNEL_ID) {
  console.error("\n❌ ERROR: BOT_TOKEN or CHANNEL_ID is missing!");
  process.exit(1);
} else {
  console.log("\n✅ Environment variables loaded successfully!");
}
