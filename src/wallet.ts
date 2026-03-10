import { HDWallet, Roles } from '@midnight-ntwrk/wallet-sdk-hd';
import { ShieldedWallet } from '@midnight-ntwrk/wallet-sdk-shielded';
import {
  UnshieldedWallet,
  NoOpTransactionHistoryStorage,
  PublicKey,
  createKeystore,
  type UnshieldedKeystore,
} from '@midnight-ntwrk/wallet-sdk-unshielded-wallet';
import { DustWallet } from '@midnight-ntwrk/wallet-sdk-dust-wallet';
import { WalletFacade } from '@midnight-ntwrk/wallet-sdk-facade';
import type { WalletFacade as WalletFacadeType } from '@midnight-ntwrk/wallet-sdk-facade';
import { ZswapSecretKeys, DustSecretKey } from '@midnight-ntwrk/ledger-v7';
import type { CoinPublicKey, EncPublicKey, FinalizedTransaction } from '@midnight-ntwrk/ledger-v7';
import type { UnboundTransaction, WalletProvider } from '@midnight-ntwrk/midnight-js-types';
import { NETWORK_ID, ENDPOINTS, COST_PARAMS, DUST_PARAMS, SYNC_TIMEOUT_MS } from './config.js';

export interface WalletKeys {
  shieldedSecretKeys: ZswapSecretKeys;
  dustSecretKey: DustSecretKey;
  unshieldedKeystore: UnshieldedKeystore;
}

export interface WalletConnection {
  walletFacade: WalletFacadeType;
  walletProvider: DustWalletProvider;
  keys: WalletKeys;
}

export function hexToBytes(hex: string): Uint8Array {
  const cleaned = hex.replace(/^0x/, '');
  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function uint8ArrayToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function deriveWalletKeys(seedHex: string): WalletKeys {
  const hdWallet = HDWallet.fromSeed(hexToBytes(seedHex));
  if (hdWallet.type !== 'seedOk') throw new Error('Failed to initialize HDWallet');

  const derivationResult = hdWallet.hdWallet
    .selectAccount(0)
    .selectRoles([Roles.Zswap, Roles.NightExternal, Roles.Dust])
    .deriveKeysAt(0);
  if (derivationResult.type !== 'keysDerived') throw new Error('Failed to derive keys');

  hdWallet.hdWallet.clear();

  return {
    shieldedSecretKeys: ZswapSecretKeys.fromSeed(derivationResult.keys[Roles.Zswap]),
    dustSecretKey: DustSecretKey.fromSeed(derivationResult.keys[Roles.Dust]),
    unshieldedKeystore: createKeystore(derivationResult.keys[Roles.NightExternal], NETWORK_ID),
  };
}

class DustWalletProvider implements WalletProvider {
  #wallet: WalletFacadeType;
  #zswapSecretKeys: ZswapSecretKeys;
  #dustSecretKey: DustSecretKey;

  constructor(wallet: WalletFacadeType, zswap: ZswapSecretKeys, dust: DustSecretKey) {
    this.#wallet = wallet;
    this.#zswapSecretKeys = zswap;
    this.#dustSecretKey = dust;
  }

  getCoinPublicKey(): CoinPublicKey {
    return this.#zswapSecretKeys.coinPublicKey;
  }

  getEncryptionPublicKey(): EncPublicKey {
    return this.#zswapSecretKeys.encryptionPublicKey;
  }

  async balanceTx(tx: UnboundTransaction, ttl?: Date): Promise<FinalizedTransaction> {
    const realTtl = ttl ?? new Date(Date.now() + 5 * 60 * 1000);
    const recipe = await this.#wallet.balanceUnboundTransaction(
      tx,
      { shieldedSecretKeys: this.#zswapSecretKeys, dustSecretKey: this.#dustSecretKey },
      { ttl: realTtl }
    );
    return await this.#wallet.finalizeRecipe(recipe);
  }
}

export async function createAndSyncWallet(seedHex: string): Promise<WalletConnection> {
  const walletConfig = {
    networkId: NETWORK_ID,
    costParameters: COST_PARAMS,
    relayURL: new URL(ENDPOINTS.nodeUrl),
    provingServerUrl: new URL(ENDPOINTS.proofServerUrl),
    indexerClientConnection: {
      indexerHttpUrl: ENDPOINTS.indexerHttpUrl,
      indexerWsUrl: ENDPOINTS.indexerWsUrl,
    },
  };

  const keys = deriveWalletKeys(seedHex);

  const shieldedWallet = ShieldedWallet(walletConfig).startWithSecretKeys(keys.shieldedSecretKeys);
  const unshieldedWallet = UnshieldedWallet({
    ...walletConfig,
    txHistoryStorage: new NoOpTransactionHistoryStorage(),
  }).startWithPublicKey(PublicKey.fromKeyStore(keys.unshieldedKeystore));
  const dustWallet = DustWallet(walletConfig).startWithSecretKey(keys.dustSecretKey, DUST_PARAMS);

  const walletFacade = new WalletFacade(shieldedWallet, unshieldedWallet, dustWallet);
  const walletProvider = new DustWalletProvider(walletFacade, keys.shieldedSecretKeys, keys.dustSecretKey);

  await walletFacade.start(keys.shieldedSecretKeys, keys.dustSecretKey);

  const syncPromise = Promise.all([
    walletFacade.shielded.waitForSyncedState(),
    walletFacade.unshielded.waitForSyncedState(),
    walletFacade.dust.waitForSyncedState(),
  ]);
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Wallet sync timed out after ${SYNC_TIMEOUT_MS / 1000}s`)), SYNC_TIMEOUT_MS)
  );
  await Promise.race([syncPromise, timeout]);

  return { walletFacade, walletProvider, keys };
}
