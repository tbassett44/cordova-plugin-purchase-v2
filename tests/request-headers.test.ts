import '../www/store';

// The production/sandbox options accept a `headers` function, called before every
// validation and restore request so values like `Authorization: Bearer <token>` stay fresh.

const noop = () => {};
const quietLogger = () => new CdvPurchase.Logger({ verbosity: CdvPurchase.LogLevel.QUIET });

function makeValidator(validator: string | CdvPurchase.Validator.Target, getRequestHeaders?: () => Promise<Record<string, string> | undefined>) {
  const logger = quietLogger();
  const adapter = {
    id: CdvPurchase.Platform.GOOGLE_PLAY,
    receiptValidationBody: async (receipt: CdvPurchase.Receipt) => ({
      id: 'product',
      type: CdvPurchase.ProductType.PAID_SUBSCRIPTION,
      products: [],
      transaction: { type: CdvPurchase.Platform.GOOGLE_PLAY, id: (receipt as any).testId, purchaseToken: (receipt as any).testId, signature: '', receipt: '' },
    }),
    handleReceiptValidationResponse: async () => {},
  } as unknown as CdvPurchase.Adapter;
  return new CdvPurchase.Internal.Validator({
    validator,
    localReceipts: [],
    adapters: { find: () => adapter } as unknown as CdvPurchase.Internal.Adapters,
    validator_privacy_policy: undefined,
    getApplicationUsername: () => undefined,
    getRequestHeaders,
    verifiedCallbacks: new CdvPurchase.Internal.Callbacks<CdvPurchase.VerifiedReceipt>(logger, 'verified'),
    unverifiedCallbacks: new CdvPurchase.Internal.Callbacks<CdvPurchase.UnverifiedReceipt>(logger, 'unverified'),
    finish: async () => {},
  }, logger);
}

function makeReceipt(testId: string): CdvPurchase.Receipt {
  const receipt = new CdvPurchase.Receipt(CdvPurchase.Platform.GOOGLE_PLAY, { verify: async () => {}, finish: async () => {} });
  (receipt as any).testId = testId;
  return receipt;
}

async function validate(validator: CdvPurchase.Internal.Validator, testId: string) {
  validator.add(makeReceipt(testId));
  validator.run();
  await new Promise(r => setTimeout(r, 10));
}

describe('Validator: dynamic request headers', () => {
  let sentHeaders: (Record<string, string> | undefined)[];
  let originalAjax: typeof CdvPurchase.Utils.ajax;

  beforeEach(() => {
    sentHeaders = [];
    originalAjax = CdvPurchase.Utils.ajax;
    (CdvPurchase.Utils as any).ajax = (_log: any, options: any) => { sentHeaders.push(options.customHeaders); return { done: noop }; };
  });
  afterEach(() => { (CdvPurchase.Utils as any).ajax = originalAjax; });

  test('calls the headers function before every request', async () => {
    let token = 'first';
    const validator = makeValidator('https://example.test/validate', async () => ({ Authorization: 'Bearer ' + token }));
    await validate(validator, 'tx1');
    token = 'second';
    await validate(validator, 'tx2');
    expect(sentHeaders).toEqual([{ Authorization: 'Bearer first' }, { Authorization: 'Bearer second' }]);
  });

  test('merges over static target headers without mutating the target', async () => {
    const target: CdvPurchase.Validator.Target = { url: 'https://example.test/validate', headers: { 'X-App': 'actualize', Authorization: 'stale' } };
    const validator = makeValidator(target, async () => ({ Authorization: 'Bearer fresh' }));
    await validate(validator, 'tx1');
    expect(sentHeaders).toEqual([{ 'X-App': 'actualize', Authorization: 'Bearer fresh' }]);
    expect(target.headers).toEqual({ 'X-App': 'actualize', Authorization: 'stale' });
  });

  test('sends no custom headers when no function is set', async () => {
    const validator = makeValidator('https://example.test/validate');
    await validate(validator, 'tx1');
    expect(sentHeaders).toEqual([undefined]);
  });
});

describe('Store: headers from production/sandbox options', () => {
  function platformKey(store: CdvPurchase.Store) {
    return store.defaultPlatform() === CdvPurchase.Platform.GOOGLE_PLAY ? 'google' : 'apple';
  }

  test('uses the per-platform headers function', async () => {
    const store = new CdvPurchase.Store();
    let token = 'a';
    const headers = () => ({ Authorization: 'Bearer ' + token });
    (store as any)._applyEnvironmentConfig('production', [{ platform: store.defaultPlatform(), options: {
      production: { [platformKey(store)]: { validator: 'https://example.test/v', headers } },
    } }]);
    expect(store.requestHeaders).toBe(headers);
    expect(await store.resolveRequestHeaders()).toEqual({ Authorization: 'Bearer a' });
    token = 'b';
    expect(await store.resolveRequestHeaders()).toEqual({ Authorization: 'Bearer b' });
  });

  test('falls back to the environment-level headers, and picks the right environment', async () => {
    const store = new CdvPurchase.Store();
    (store as any)._applyEnvironmentConfig('sandbox', [{ platform: store.defaultPlatform(), options: {
      production: { validator: 'https://example.test/prod', headers: () => ({ Authorization: 'prod' }) },
      sandbox: { validator: 'https://example.test/sandbox', headers: () => ({ Authorization: 'sandbox' }) },
    } }]);
    expect(store.validator).toBe('https://example.test/sandbox');
    expect(await store.resolveRequestHeaders()).toEqual({ Authorization: 'sandbox' });
  });

  test('supports async functions and plain objects', async () => {
    const store = new CdvPurchase.Store();
    store.requestHeaders = async () => ({ Authorization: 'async' });
    expect(await store.resolveRequestHeaders()).toEqual({ Authorization: 'async' });

    const other = new CdvPurchase.Store();
    (other as any)._applyEnvironmentConfig('production', [{ platform: other.defaultPlatform(), options: {
      production: { validator: 'https://example.test/v', headers: { 'X-Static': '1' } },
    } }]);
    expect(await other.resolveRequestHeaders()).toEqual({ 'X-Static': '1' });
  });

  test('a failing headers function sends the request without them', async () => {
    const store = new CdvPurchase.Store();
    store.verbosity = CdvPurchase.LogLevel.QUIET;
    store.requestHeaders = () => { throw new Error('no token'); };
    await expect(store.resolveRequestHeaders()).resolves.toBeUndefined();
  });
});
