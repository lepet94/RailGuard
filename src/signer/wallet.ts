// RailGuard — agent wallet (burner, Sepolia testnet only).
// The wallet ONLY signs transactions that passed every policy check AND
// simulation. It never signs anything else.
import { ethers } from "ethers";

export function loadAgentWallet(
  provider: ethers.Provider,
  privateKey: string
): ethers.Wallet {
  return new ethers.Wallet(privateKey, provider);
}

/** Generate a fresh burner wallet. Private key is printed once — store it in
 *  .env (AGENT_PRIVATE_KEY) and never commit it. */
export function generateBurnerWallet(): { address: string; privateKey: string } {
  const wallet = ethers.Wallet.createRandom();
  return { address: wallet.address, privateKey: wallet.privateKey };
}
