namespace CdvPurchase {
  export namespace Internal {

    /** Analyze the list of local receipts. */
    export class LocalReceipts {

      /**
       * Find the latest transaction for a given product, from those reported by the device.
       */
      static find(localReceipts: Receipt[], product?: { id: string; platform?: Platform }): Transaction | undefined {
        return LocalReceipts.findWithPlatform(localReceipts, product)?.transaction;
      }

      /**
       * Find the transaction for a product, and the platform of the receipt it comes from.
       *
       * Google Play transactions use the upstream 13.20 selection (newest known purchase date).
       * Every other platform keeps the original cordova-plugin-purchase-v2 3.3.3 selection
       * unchanged (iOS has been running on it in production).
       */
      private static findWithPlatform(localReceipts: Receipt[], product?: { id: string; platform?: Platform }): { transaction: Transaction; platform: Platform } | undefined {
        if (!product) return undefined;
        let found: Transaction | undefined;
        let foundPlatform: Platform | undefined;
        for (const receipt of localReceipts) {
          if (product.platform && receipt.platform !== product.platform) continue;
          for (const transaction of receipt.transactions) {
            for (const trProducts of transaction.products) {
              if (trProducts.id === product.id) {
                const googlePlay = receipt.platform === Platform.GOOGLE_PLAY && foundPlatform === Platform.GOOGLE_PLAY;
                if (!found || (googlePlay
                  ? LocalReceipts.isNewerGooglePlay(transaction, found)
                  // No matching transaction has been found or the tested one is newer than the already found one?
                  // Then we chose the tested one.
                  : (transaction.purchaseDate ?? 0) < (found.purchaseDate ?? 1))) {
                  found = transaction;
                  foundPlatform = receipt.platform;
                }
              }
            }
          }
        }
        return found && foundPlatform ? { transaction: found, platform: foundPlatform } : undefined;
      }

      /** Google Play: select the newer known date; preserve existing ordering when either date is missing. */
      private static isNewerGooglePlay(transaction: Transaction, found: Transaction): boolean {
        return transaction.purchaseDate && found.purchaseDate
          ? transaction.purchaseDate > found.purchaseDate
          : (transaction.purchaseDate ?? 0) < (found.purchaseDate ?? 1);
      }

      /** Return true if a product is owned */
      static isOwned(localReceipts: Receipt[], product?: { id: string; platform?: Platform }) {
        if (!product) return false;
        const transaction = LocalReceipts.find(localReceipts, product);
        if (!transaction) return false;
        if (transaction.isConsumed) return false;
        if (transaction.isPending) return false;
        if (transaction.expirationDate) return transaction.expirationDate.getTime() > +new Date();
        return true;
      }

      static canPurchase(localReceipts: Receipt[], product?: { id: string; platform?: Platform }) {
        if (!product) return false;
        const entry = LocalReceipts.findWithPlatform(localReceipts, product);
        if (!entry) return true;
        const transaction = entry.transaction;
        if (transaction.isConsumed) return true;
        if (entry.platform === Platform.GOOGLE_PLAY) {
          // Google Play (upstream 13.20): a pending or owned purchase can't be bought again.
          if (transaction.isPending) return false;
          if (transaction.expirationDate) return transaction.expirationDate.getTime() <= +new Date();
          return false;
        }
        // Other platforms: original 3.3.3 behavior.
        if (transaction.expirationDate) return transaction.expirationDate.getTime() <= +new Date();
        return true;
      }
    }
  }
}
