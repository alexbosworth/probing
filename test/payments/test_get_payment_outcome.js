const EventEmitter = require('events');
const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const {makeRpcPayment} = require('./../fixtures');
const method = require('./../../payments/get_payment_outcome');

const id = '02'.repeat(32);
const {nextTick} = process;
const notInitiatedErr = {details: `payment isn't initiated`};

// Payments in the RPC payment fixture are to the key at the end of the path
const [destination] = makeRpcPayment({}).path;

// Make an LND object that answers payment tracking with a series of results
const makeLnd = ({results}) => {
  const pending = results.slice();

  return {
    router: {
      trackPaymentV2: ({}) => {
        const emitter = new EventEmitter();
        const result = pending.shift();

        emitter.cancel = () => {};

        nextTick(() => {
          if (!!result.err) {
            return emitter.emit('error', result.err);
          }

          if (!!result.is_end) {
            return emitter.emit('end');
          }

          return emitter.emit('data', makeRpcPayment(result));
        });

        return emitter;
      },
    },
  };
};

const makeArgs = overrides => {
  const args = {
    id,
    lnd: makeLnd({results: [{fee_msat: '10', status: 'SUCCEEDED'}]}),
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

// The outcome of a payment that settled with a fee of 10 millitokens
const makeExpected = overrides => {
  const hops = [{
    channel: '0x0x1',
    fee: 0,
    fee_mtokens: '10',
    forward: 100000,
    forward_mtokens: '100000000',
    public_key: destination,
    timeout: 145,
  }];

  const expected = {
    failed: undefined,
    is_found: true,
    payment: {
      destination,
      hops,
      id,
      confirmed_at: '1970-01-01T00:00:02.000Z',
      created_at: '1970-01-01T00:00:01.000Z',
      fee: 0,
      fee_mtokens: '10',
      index: '1',
      mtokens: '100000010',
      paths: [{
        hops,
        fee: 0,
        fee_mtokens: '10',
        mtokens: '100000010',
        payment: undefined,
        timeout: 145,
        tokens: 100000,
        total_mtokens: undefined,
      }],
      request: undefined,
      safe_fee: 1,
      safe_tokens: 100001,
      secret: '01'.repeat(32),
      timeout: 145,
      tokens: 100000,
    },
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({id: undefined}),
    description: 'A payment hash is required',
    error: [400, 'ExpectedPaymentHashToGetPaymentOutcome'],
  },
  {
    args: makeArgs({lnd: undefined}),
    description: 'LND is required',
    error: [400, 'ExpectedLndToGetPaymentOutcome'],
  },
  {
    args: makeArgs({lnd: makeLnd({results: [{err: 'err'}]})}),
    description: 'Errors looking up the payment are passed back',
    error: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
  },
  {
    args: makeArgs({lnd: makeLnd({results: [{err: notInitiatedErr}]})}),
    description: 'A payment that LND has no record of is not found',
    expected: makeExpected({is_found: false, payment: undefined}),
  },
  {
    args: makeArgs({}),
    description: 'A settled payment is returned',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({lnd: makeLnd({results: [{status: 'FAILED'}]})}),
    description: 'A failed payment is returned',
    expected: makeExpected({
      failed: {
        id,
        is_canceled: false,
        is_insufficient_balance: false,
        is_invalid_payment: false,
        is_pathfinding_timeout: false,
        is_route_not_found: true,
      },
      payment: undefined,
    }),
  },
  {
    args: makeArgs({
      lnd: makeLnd({
        results: [
          {status: 'IN_FLIGHT'},
          {fee_msat: '10', status: 'SUCCEEDED'},
        ],
      }),
    }),
    description: 'A payment in flight is waited on until it settles',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      lnd: makeLnd({
        results: [
          {status: 'IN_FLIGHT'},
          {is_invalid_payment: true, status: 'FAILED'},
        ],
      }),
    }),
    description: 'A payment in flight is waited on until it fails',
    expected: makeExpected({
      failed: {
        id,
        is_canceled: false,
        is_insufficient_balance: false,
        is_invalid_payment: true,
        is_pathfinding_timeout: false,
        is_route_not_found: false,
      },
      payment: undefined,
    }),
  },
  {
    args: makeArgs({
      lnd: makeLnd({results: [{status: 'IN_FLIGHT'}, {err: 'err'}]}),
    }),
    description: 'Errors waiting on a payment in flight are passed back',
    error: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
  },
  {
    args: makeArgs({
      lnd: makeLnd({results: [{status: 'IN_FLIGHT'}, {is_end: true}]}),
    }),
    description: 'An end to tracking a payment in flight is an error',
    error: [503, 'UnknownOutcomeOfPayment'],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(method(args), error, 'Got expected error');
    } else {
      strictSame(await method(args), expected, 'Got expected outcome');
    }

    return;
  });
});
