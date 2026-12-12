import '../www/store';

// A failed Google Play setup (e.g. SERVICE_DISCONNECTED) is retried until the
// Play Store answers, so the store still becomes ready without an app restart.

const noop = () => {};

function makeContext(errors: CdvPurchase.IError[]): any {
  return {
    verbosity: CdvPurchase.LogLevel.QUIET,
    apiDecorators: {
      canPurchase: () => true,
      finish: () => Promise.resolve(),
      order: () => Promise.resolve(undefined),
      owned: () => false,
      verify: () => Promise.resolve(),
    },
    getApplicationUsername: () => 'user',
    listener: { productsUpdated: noop, receiptsUpdated: noop, receiptsReady: noop },
    log: new CdvPurchase.Logger({ verbosity: CdvPurchase.LogLevel.QUIET }),
    error: (error: CdvPurchase.IError) => { errors.push(error); },
    registeredProducts: new CdvPurchase.Internal.RegisteredProducts(),
  };
}

describe('GooglePlay adapter: setup retry', () => {
  afterEach(() => { (CdvPurchase.GooglePlay.Adapter as any)._instance = undefined; });

  test('runs the native setup again after a failure', async () => {
    const errors: CdvPurchase.IError[] = [];
    const adapter = new CdvPurchase.GooglePlay.Adapter(makeContext(errors), 0);
    let attempts = 0;
    adapter.bridge.init = (success, fail) => {
      attempts++;
      if (attempts === 1) {
        fail('Setup failure. SERVICE_DISCONNECTED: Service connection is disconnected.', CdvPurchase.ErrorCode.SETUP);
      } else {
        success();
      }
    };
    // Run retries right away instead of after the back-off delay.
    adapter.retry.retry = (fn: Function) => { fn(); };

    await expect(adapter.initialize()).resolves.toBeUndefined();
    expect(attempts).toBe(2);
    expect(errors.map(e => e.code)).toEqual([CdvPurchase.ErrorCode.SETUP]);
  });

  test('does not retry when the Play Store is blocked', async () => {
    const errors: CdvPurchase.IError[] = [];
    const adapter = new CdvPurchase.GooglePlay.Adapter(makeContext(errors), 0);
    let attempts = 0;
    adapter.bridge.init = (_success, fail) => {
      attempts++;
      fail('Play Store is blocked on this device', CdvPurchase.ErrorCode.STORE_BLOCKED);
    };
    adapter.retry.retry = (fn: Function) => { fn(); };

    const result = await adapter.initialize();
    expect(result?.code).toBe(CdvPurchase.ErrorCode.STORE_BLOCKED);
    expect(attempts).toBe(1);
  });
});
