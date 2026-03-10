import { CompiledContract } from '@midnight-ntwrk/compact-js';
import type { Contract } from '@midnight-ntwrk/compact-js';
import { deployContract, createUnprovenCallTx, submitTx } from '@midnight-ntwrk/midnight-js-contracts';
import type { CallTxOptionsBase } from '@midnight-ntwrk/midnight-js-contracts';
import { SucceedEntirely } from '@midnight-ntwrk/midnight-js-types';
import type { MidnightProviders, FinalizedTxData } from '@midnight-ntwrk/midnight-js-types';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import {
  persistentCommit,
  CompactTypeBytes,
  CompactTypeVector,
} from '@midnight-ntwrk/compact-runtime';
import * as ReproContract from '../contract/out/contract/index.js';
import { ENDPOINTS } from './config.js';
import type { WalletConnection } from './wallet.js';
import { hexToBytes, uint8ArrayToHex } from './wallet.js';

export type ReproContractType = ReproContract.Contract<undefined>;
export type ReproCircuitId = Contract.ImpureCircuitId<ReproContractType>;
type ReproProviders = MidnightProviders<ReproCircuitId>;

const CompiledReproContract = CompiledContract.make<ReproContractType>(
  'Repro',
  ReproContract.Contract
).pipe(CompiledContract.withVacantWitnesses, CompiledContract.withCompiledFileAssets('./contract/out'));

export function buildProviders(wallet: WalletConnection): ReproProviders {
  const zkConfigProvider = new NodeZkConfigProvider<ReproCircuitId>('./contract/out');

  return {
    midnightProvider: {
      async submitTx(tx) {
        await wallet.walletFacade.submitTransaction(tx);
        return tx.identifiers()[0];
      },
    },
    privateStateProvider: levelPrivateStateProvider({
      midnightDbName: '.midnight-private-state',
      privateStoragePasswordProvider: () => 'demo-password-for-local-dev',
    }),
    proofProvider: httpClientProofProvider(ENDPOINTS.proofServerUrl, zkConfigProvider),
    publicDataProvider: indexerPublicDataProvider(ENDPOINTS.indexerHttpUrl, ENDPOINTS.indexerWsUrl),
    walletProvider: wallet.walletProvider,
    zkConfigProvider,
  };
}

export async function deploy(providers: ReproProviders) {
  return deployContract(providers, { compiledContract: CompiledReproContract });
}

export async function callCircuit<ICK extends ReproCircuitId>(
  providers: ReproProviders,
  contractAddress: string,
  circuitId: ICK,
  args: Contract.CircuitParameters<ReproContractType, ICK>
): Promise<FinalizedTxData> {
  const options = {
    contractAddress,
    compiledContract: CompiledReproContract,
    circuitId,
    args,
  } as CallTxOptionsBase<ReproContractType, ICK>;

  const callTxData = await createUnprovenCallTx(providers, options);
  const finalized = await submitTx(providers, {
    unprovenTx: callTxData.private.unprovenTx,
    circuitId,
  });

  if (finalized.status !== SucceedEntirely) {
    throw new Error(`Transaction failed: circuitId=${String(circuitId)}, status=${finalized.status}`);
  }

  return finalized;
}

const DERIVE_TOKEN_PROTOCOL = (() => {
  const bytes = new TextEncoder().encode('midnight:derive_token');
  const padded = new Uint8Array(32);
  padded.set(bytes);
  return padded;
})();

export function deriveTokenColor(domainSepHex: string, contractAddress: string): string {
  const bytes32 = new CompactTypeBytes(32);
  const vec2 = new CompactTypeVector(2, bytes32);
  const result = persistentCommit(vec2, [hexToBytes(domainSepHex), hexToBytes(contractAddress)], DERIVE_TOKEN_PROTOCOL);
  return uint8ArrayToHex(result);
}
