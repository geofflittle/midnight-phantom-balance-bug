/**
 * Reproduction of phantom-balance bug in the Midnight wallet SDK.
 *
 * BUG: After a burn (receiveShielded + sendImmediateShielded to burn address),
 * the wallet still reports the burned tokens as balance. These phantom tokens
 * are unspendable ("Failed to prove transaction").
 *
 * STEPS:
 *   1. Create wallet, deploy contract, mint 100 tokens -> balance = 100
 *   2. Burn 100 tokens via contract
 *   3. Check balance -> should be 0, but wallet reports 100
 *   4. Try to burn the phantom 100 -> fails with "Failed to prove transaction"
 *
 * USAGE:
 *   MNEMONIC="your funded mnemonic" bun src/repro.ts
 */

import * as crypto from 'crypto';
import * as bip39 from '@scure/bip39';
import { encodeCoinPublicKey } from '@midnight-ntwrk/ledger-v7';
import { setNetworkId } from '@midnight-ntwrk/midnight-js-network-id';
import type { Subscription } from 'rxjs';
import { DOMAIN_SEP, NETWORK_ID } from './config.js';
import { hexToBytes, uint8ArrayToHex, createAndSyncWallet, type WalletConnection } from './wallet.js';
import { buildProviders, deploy, callCircuit, deriveTokenColor } from './contract.js';

// Continuous subscription — logs every state change as it happens
function subscribeToBalances(wallet: WalletConnection, tokenColor: string): Subscription {
  const start = Date.now();
  return wallet.walletFacade.shielded.state.subscribe((state) => {
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);
    const bal = state.balances[tokenColor] ?? 0n;
    const available = state.availableCoins.filter((c) => c.coin.type === tokenColor);
    const pending = state.pendingCoins.filter((c) => c.coin.type === tokenColor);
    console.log(`  [stream ${elapsed}s] balance=${bal} available=${available.length} pending=${pending.length}`);
  });
}

// Polling wait — uses waitForSyncedState to gate progress
async function waitForBalance(
  wallet: WalletConnection,
  tokenColor: string,
  expected: bigint,
  timeoutMs = 60_000
): Promise<bigint> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const state = await wallet.walletFacade.shielded.waitForSyncedState();
    const bal = state.balances[tokenColor] ?? 0n;
    console.log(`  [sync] balance=${bal}`);
    if (bal === expected) return bal;
    await new Promise((r) => setTimeout(r, 2000));
  }
  const state = await wallet.walletFacade.shielded.waitForSyncedState();
  return state.balances[tokenColor] ?? 0n;
}

async function main(): Promise<void> {
  const mnemonic = process.env.MNEMONIC;
  if (!mnemonic) {
    console.error('Set MNEMONIC env var to a funded wallet mnemonic');
    process.exit(1);
  }

  setNetworkId(NETWORK_ID);
  const seedHex = uint8ArrayToHex(bip39.mnemonicToSeedSync(mnemonic.trim().split(/\s+/).join(' ')));

  // Step 1: Create wallet and sync
  console.log('Step 1: Creating and syncing wallet...');
  const wallet = await createAndSyncWallet(seedHex);
  console.log('  Wallet synced');

  // Step 2: Deploy contract
  console.log('Step 2: Deploying contract...');
  const providers = buildProviders(wallet);
  const deployed = await deploy(providers);
  const contractAddress = deployed.deployTxData.public.contractAddress;
  const tokenColor = deriveTokenColor(DOMAIN_SEP, contractAddress);
  console.log('  Contract:', contractAddress);
  console.log('  Token color:', tokenColor);

  // Start continuous state subscription
  const sub = subscribeToBalances(wallet, tokenColor);

  // Step 3: Mint 100 tokens
  console.log('Step 3: Minting 100 tokens...');
  const recipient = encodeCoinPublicKey(wallet.keys.shieldedSecretKeys.coinPublicKey);
  await callCircuit(providers, contractAddress, 'mint', [hexToBytes(DOMAIN_SEP), 100n, recipient]);
  await waitForBalance(wallet, tokenColor, 100n);

  // Step 4: Burn 100 tokens
  console.log('Step 4: Burning 100 tokens...');
  await callCircuit(providers, contractAddress, 'burn', [{
    nonce: crypto.randomBytes(32),
    color: hexToBytes(tokenColor),
    value: 100n,
  }]);
  const finalBalance = await waitForBalance(wallet, tokenColor, 0n);

  sub.unsubscribe();

  // Result
  console.log('\nRESULT');
  console.log('  Minted:           100');
  console.log('  Burned:           100');
  console.log('  Expected balance: 0');
  console.log('  Actual balance:  ', finalBalance.toString());

  if (finalBalance !== 0n) {
    console.log('\n>>> BUG: wallet reports phantom balance after burn');

    // Step 5: Try to spend the phantom coins
    console.log('\nStep 5: Attempting to burn phantom tokens...');
    try {
      await callCircuit(providers, contractAddress, 'burn', [{
        nonce: crypto.randomBytes(32),
        color: hexToBytes(tokenColor),
        value: finalBalance,
      }]);
      console.log('  Burn succeeded — wallet found real coins');
    } catch (err) {
      console.log('  Burn failed:', err instanceof Error ? err.message : err);
      console.log('\n>>> Phantom coins are unspendable.');
    }
  } else {
    console.log('\n>>> Balance correct — bug not reproduced.');
  }

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
