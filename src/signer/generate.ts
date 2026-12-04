// Generate a fresh Sepolia burner wallet and write it to .env.
// The private key is written to the file ONLY — never printed.
import { promises as fs } from "node:fs";
import { generateBurnerWallet } from "./wallet.js";

const { address, privateKey } = generateBurnerWallet();
const envPath = new URL("../../.env", import.meta.url).pathname;
let existing = "";
try {
  existing = await fs.readFile(envPath, "utf8");
} catch {
  existing = "";
}
if (/^AGENT_PRIVATE_KEY=.+/m.test(existing)) {
  console.log("AGENT_PRIVATE_KEY already set in .env — refusing to overwrite.");
  console.log("Burner address in .env is unchanged.");
  process.exit(0);
}
const line = `AGENT_PRIVATE_KEY=${privateKey}\n`;
await fs.writeFile(envPath, existing + line, { mode: 0o600 });
await fs.chmod(envPath, 0o600);
console.log("New burner wallet generated.");
console.log("Address (fund this with Sepolia ETH from a faucet):", address);
console.log("Private key saved to .env (mode 600, git-ignored).");
