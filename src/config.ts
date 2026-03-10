import { NetworkId } from '@midnight-ntwrk/wallet-sdk-abstractions';
import { DustParameters } from '@midnight-ntwrk/ledger-v7';

export const DOMAIN_SEP = '0000000000000000000000000000000000000000000000000000000000000000';

export const NETWORK_ID = NetworkId.NetworkId.PreProd;

export const ENDPOINTS = {
  nodeUrl: 'wss://rpc.preprod.midnight.network/ws',
  proofServerUrl: 'http://127.0.0.1:6300',
  indexerHttpUrl: 'https://indexer.preprod.midnight.network/api/v3/graphql',
  indexerWsUrl: 'wss://indexer.preprod.midnight.network/api/v3/graphql/ws',
};

export const DUST_PARAMS = new DustParameters(5_000_000_000n, 8_267n, 3n * 60n * 60n);

export const COST_PARAMS = {
  additionalFeeOverhead: 50_000_000_000_000n,
  feeBlocksMargin: 0,
} as const;

export const SYNC_TIMEOUT_MS = 600_000;
