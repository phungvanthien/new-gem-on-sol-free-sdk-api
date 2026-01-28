/**
 * Reusable Solana Account Subscription Service
 * Can be used in Node.js/TypeScript projects to subscribe to real-time balance changes
 */

import { Connection, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress } from '@solana/spl-token';

export interface BalanceUpdate {
  balance: number;
  raw: number;
  timestamp: number;
}

export type BalanceCallback = (update: BalanceUpdate) => void;

export class SolanaSubscriptionService {
  private connection: Connection;
  private subscriptions: Map<string, number> = new Map();
  private callbacks: Map<string, Set<BalanceCallback>> = new Map();

  constructor(connection: Connection) {
    this.connection = connection;
  }

  /**
   * Subscribe to SOL balance changes
   * @param walletAddress - Wallet public key
   * @param callback - Callback function to receive balance updates
   * @returns Unsubscribe function
   */
  subscribeToSolBalance(
    walletAddress: string,
    callback: BalanceCallback
  ): () => void {
    const key = `sol:${walletAddress}`;

    // Add callback to set
    if (!this.callbacks.has(key)) {
      this.callbacks.set(key, new Set());
    }
    this.callbacks.get(key)!.add(callback);

    // If already subscribed, just return unsubscribe for this callback
    if (this.subscriptions.has(key)) {
      return () => {
        const callbacks = this.callbacks.get(key);
        if (callbacks) {
          callbacks.delete(callback);
          if (callbacks.size === 0) {
            this.unsubscribe(key);
          }
        }
      };
    }

    // Subscribe to account changes
    const walletPublicKey = new PublicKey(walletAddress);
    const subscriptionId = this.connection.onAccountChange(
      walletPublicKey,
      (info) => {
        const balance = info.lamports / 1e9;
        const update: BalanceUpdate = {
          balance,
          raw: info.lamports,
          timestamp: Date.now(),
        };

        // Notify all callbacks
        const callbacks = this.callbacks.get(key);
        if (callbacks) {
          callbacks.forEach((cb) => {
            try {
              cb(update);
            } catch (error) {
              console.error('Error in balance callback:', error);
            }
          });
        }
      },
      { commitment: 'processed' }
    );

    this.subscriptions.set(key, subscriptionId);

    // Return unsubscribe function
    return () => {
      const callbacks = this.callbacks.get(key);
      if (callbacks) {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          this.unsubscribe(key);
        }
      }
    };
  }

  /**
   * Subscribe to SPL token balance changes
   * @param walletAddress - Wallet public key
   * @param tokenMint - Token mint address
   * @param decimals - Token decimals
   * @param callback - Callback function to receive balance updates
   * @returns Promise that resolves to unsubscribe function
   */
  async subscribeToTokenBalance(
    walletAddress: string,
    tokenMint: string,
    decimals: number,
    callback: BalanceCallback
  ): Promise<() => void> {
    const key = `token:${walletAddress}:${tokenMint}`;

    // Add callback to set
    if (!this.callbacks.has(key)) {
      this.callbacks.set(key, new Set());
    }
    this.callbacks.get(key)!.add(callback);

    // If already subscribed, just return unsubscribe for this callback
    if (this.subscriptions.has(key)) {
      return () => {
        const callbacks = this.callbacks.get(key);
        if (callbacks) {
          callbacks.delete(callback);
          if (callbacks.size === 0) {
            this.unsubscribe(key);
          }
        }
      };
    }

    // Get associated token address
    const walletPublicKey = new PublicKey(walletAddress);
    const mintPublicKey = new PublicKey(tokenMint);
    const associatedTokenAddress = await getAssociatedTokenAddress(
      mintPublicKey,
      walletPublicKey
    );

    // Subscribe to account changes
    const subscriptionId = this.connection.onAccountChange(
      associatedTokenAddress,
      (info) => {
        const d = info.data;
        let balance = 0;
        let raw = 0;

        if (d.length === 165 || d.length === 182) {
          const low = d.readUInt32LE(64);
          const high = d.readUInt32LE(68);
          raw = high * 2 ** 32 + low;
          balance = raw / 10 ** decimals;
        }

        const update: BalanceUpdate = {
          balance,
          raw,
          timestamp: Date.now(),
        };

        // Notify all callbacks
        const callbacks = this.callbacks.get(key);
        if (callbacks) {
          callbacks.forEach((cb) => {
            try {
              cb(update);
            } catch (error) {
              console.error('Error in token balance callback:', error);
            }
          });
        }
      },
      { commitment: 'processed' }
    );

    this.subscriptions.set(key, subscriptionId);

    // Return unsubscribe function
    return () => {
      const callbacks = this.callbacks.get(key);
      if (callbacks) {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          this.unsubscribe(key);
        }
      }
    };
  }

  /**
   * Get initial SOL balance
   */
  async getInitialSolBalance(walletAddress: string): Promise<BalanceUpdate> {
    const walletPublicKey = new PublicKey(walletAddress);
    const balance = await this.connection.getBalance(walletPublicKey);
    return {
      balance: balance / 1e9,
      raw: balance,
      timestamp: Date.now(),
    };
  }

  /**
   * Get initial token balance
   */
  async getInitialTokenBalance(
    walletAddress: string,
    tokenMint: string,
    decimals: number
  ): Promise<BalanceUpdate> {
    const walletPublicKey = new PublicKey(walletAddress);
    const mintPublicKey = new PublicKey(tokenMint);

    try {
      const associatedTokenAddress = await getAssociatedTokenAddress(
        mintPublicKey,
        walletPublicKey
      );

      const accountInfo = await this.connection.getAccountInfo(
        associatedTokenAddress
      );

      if (!accountInfo || !accountInfo.data) {
        return {
          balance: 0,
          raw: 0,
          timestamp: Date.now(),
        };
      }

      const d = accountInfo.data;
      if (d.length === 165 || d.length === 182) {
        const low = d.readUInt32LE(64);
        const high = d.readUInt32LE(68);
        const raw = high * 2 ** 32 + low;
        const balance = raw / 10 ** decimals;

        return {
          balance,
          raw,
          timestamp: Date.now(),
        };
      }

      return {
        balance: 0,
        raw: 0,
        timestamp: Date.now(),
      };
    } catch (error) {
      console.error(`Error getting token balance for ${tokenMint}:`, error);
      return {
        balance: 0,
        raw: 0,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * Unsubscribe from a specific subscription
   */
  private unsubscribe(key: string): void {
    const subscriptionId = this.subscriptions.get(key);
    if (subscriptionId !== undefined) {
      this.connection.removeAccountChangeListener(subscriptionId);
      this.subscriptions.delete(key);
      this.callbacks.delete(key);
    }
  }

  /**
   * Unsubscribe from all subscriptions
   */
  unsubscribeAll(): void {
    this.subscriptions.forEach((subscriptionId, key) => {
      this.connection.removeAccountChangeListener(subscriptionId);
    });
    this.subscriptions.clear();
    this.callbacks.clear();
  }

  /**
   * Get active subscriptions count
   */
  getActiveSubscriptionsCount(): number {
    return this.subscriptions.size;
  }
}
