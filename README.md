# Midnight Wallet SDK Phantom Balance Bug

Reproduction of a phantom-balance bug in the Midnight wallet SDK.

## Bug Summary

After a contract burns shielded tokens using `receiveShielded` + `sendImmediateShielded` to the burn address, the wallet reports **phantom balance** for the burned tokens. These phantom coins are unspendable ("Failed to prove transaction").

This occurs within the same wallet session — no state clear or restart is required.

The wallet's `state` observable briefly reports the correct balance (0) after the burn, then ~20 seconds later the phantom coin reappears. `waitForSyncedState` consistently reports the wrong balance.

## Steps to Reproduce

### Prerequisites

- **Proof server** running on `localhost:6300`
- **`$COMPACTC`** env var set to the path of the Compact compiler
- **Network access** to Midnight preprod
- **Funded wallet** — a mnemonic with tNIGHT tokens (use the [preprod faucet](https://faucet.preprod.midnight.network/))

### Setup

```bash
bun install
bun run compile
```

### Run

```bash
MNEMONIC="your funded mnemonic" bun src/repro.ts
```

## What the Script Does

1. Creates a wallet, deploys a minimal contract, mints 100 shielded tokens
2. Burns all 100 tokens via the contract
3. Observes the wallet balance via both the `state` subscription and `waitForSyncedState` polling

### Expected Result

Balance should be **0** after burning all 100 tokens.

### Actual Result

```
Step 3: Minting 100 tokens...
  [stream 0.0s] balance=0 available=0 pending=0
  [stream 17.1s] balance=100 available=1 pending=0
  [sync] balance=100
Step 4: Burning 100 tokens...
  [stream 22.1s] balance=0 available=0 pending=0    <-- correct briefly
  [stream 40.9s] balance=0 available=0 pending=0
  [stream 41.0s] balance=100 available=1 pending=0   <-- phantom coin reappears
  [sync] balance=100                                  <-- never sees 0
  [sync] balance=100
  ...
```

The wallet processes the burn correctly (balance briefly drops to 0), but the indexer sync replays the transaction and re-adds the burned coin as available.

## The Contract

The minimal Compact contract (`contract/repro.compact`) has two circuits:

- **`mint`** — Mints shielded tokens to a recipient
- **`burn`** — Receives shielded tokens and burns them: `receiveShielded(coin)` + `sendImmediateShielded(coin, burnAddress, value)`

This is the expected pattern for burning shielded tokens via a contract.

## SDK Versions

- `@midnight-ntwrk/wallet-sdk-*`: 1.0.0
- `@midnight-ntwrk/wallet-sdk-hd`: 3.0.0
- `@midnight-ntwrk/ledger-v7`: 7.0.0
- `@midnight-ntwrk/midnight-js-*`: 3.0.0
- `@midnight-ntwrk/compact-js`: 2.4.0
