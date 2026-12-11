## Summary

After a contract burns shielded tokens using `receiveShielded` + `sendImmediateShielded` to the burn address, the wallet reports phantom balance for the burned tokens. Attempting to spend the phantom coins fails with "Failed to prove transaction".

This occurs within the same wallet session — no state clear or restart is required.

## Compact contract

```compact
export circuit burn(coin: ShieldedCoinInfo): [] {
  receiveShielded(disclose(coin));
  sendImmediateShielded(disclose(coin), disclose(shieldedBurnAddress()), disclose(coin.value));
}
```

## Reproduction

### Prerequisites

- Proof server running on `localhost:6300`
- `$COMPACTC` env var set to the path of the Compact compiler
- A wallet mnemonic funded with tNIGHT (use the [preprod faucet](https://faucet.preprod.midnight.network/))

### Steps

```bash
bun install
bun run compile
MNEMONIC="your funded mnemonic" bun src/repro.ts
```

The script will:

1. Create wallet, deploy contract, mint 100 shielded tokens
2. Burn all 100 tokens via the contract
3. Observe wallet balance via both the `state` observable and `waitForSyncedState`
4. Attempt to burn the phantom balance

Full standalone repro: https://github.com/geofflittle/midnight-phantom-balance-bug

## Expected

Balance = 0 after burning all 100 tokens.

## Actual

The `state` observable briefly reports the correct balance (0), then ~20 seconds later the phantom coin reappears. `waitForSyncedState` consistently reports the wrong balance and never sees 0. Attempting to spend the phantom coins fails.

```
Step 3: Minting 100 tokens...
  [stream 0.0s] balance=0 available=0 pending=0
  [stream 22.3s] balance=100 available=1 pending=0
  [sync] balance=100
Step 4: Burning 100 tokens...
  [stream 27.0s] balance=0 available=0 pending=0      <-- correct briefly
  [stream 45.9s] balance=0 available=0 pending=0
  [stream 46.0s] balance=100 available=1 pending=0     <-- phantom coin reappears
  [sync] balance=100                                    <-- never sees 0
  [sync] balance=100
  ...

RESULT
  Minted:           100
  Burned:           100
  Expected balance: 0
  Actual balance:   100

>>> BUG: wallet reports phantom balance after burn

Step 5: Attempting to burn phantom tokens...
  Burn failed: Failed to prove transaction

>>> Phantom coins are unspendable.
```

## Hypothesis

The wallet processes the burn correctly via the local transaction submission path (balance briefly drops to 0). The subsequent indexer sync then replays the transaction and sees the coin output from `receiveShielded`. It decrypts the coin successfully (it was originally the user's coin, encrypted to their key) and re-adds it to available balance — without accounting for `sendImmediateShielded` having already destroyed that coin in the same transaction.

## Environment

- Network: preprod
- `wallet-sdk-shielded`: 1.0.0
- `wallet-sdk-facade`: 1.0.0
- `wallet-sdk-hd`: 3.0.0
- `ledger-v7`: 7.0.0
- `compact-js`: 2.4.0
- `midnight-js-*`: 3.0.0
- `compactc`: v0.28.0
