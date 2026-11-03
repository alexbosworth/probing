const EventEmitter = require('events');
const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const {makeRpcPayment} = require('./../fixtures');
const method = require('./../../payments/get_payment_status');

const id = '02'.repeat(32);
const {nextTick} = process;
const notInitiatedErr = {details: `payment isn't initiated`};

// Make an LND object that answers payment tracking with a result
const makeLnd = ({result}) => {
  return {
    router: {
      trackPaymentV2: ({}) => {
        const emitter = new EventEmitter();

        emitter.cancel = () => {};

        nextTick(() => {
          if (!!result.err) {
            return emitter.emit('error', result.err);
          }

          return emitter.emit('data', makeRpcPayment(result));
        });

        return emitter;
      },
    },
  };
};

const makeArgs = overrides => {
  const args = {id, lnd: makeLnd({result: {status: 'SUCCEEDED'}})};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {
    is_confirmed: true,
    is_failed: false,
    is_found: true,
    is_pending: false,
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({id: undefined}),
    description: 'A payment hash is required',
    error: [400, 'ExpectedPaymentHashToGetPaymentStatus'],
  },
  {
    args: makeArgs({lnd: undefined}),
    description: 'LND is required',
    error: [400, 'ExpectedLndToGetPaymentStatus'],
  },
  {
    args: makeArgs({lnd: makeLnd({result: {err: 'err'}})}),
    description: 'Errors looking up the payment are passed back',
    error: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
  },
  {
    args: makeArgs({lnd: makeLnd({result: {err: notInitiatedErr}})}),
    description: 'A payment that LND has no record of is not found',
    expected: makeExpected({is_confirmed: false, is_found: false}),
  },
  {
    args: makeArgs({}),
    description: 'A settled payment is confirmed',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({lnd: makeLnd({result: {status: 'FAILED'}})}),
    description: 'A failed payment is failed',
    expected: makeExpected({is_confirmed: false, is_failed: true}),
  },
  {
    args: makeArgs({lnd: makeLnd({result: {status: 'IN_FLIGHT'}})}),
    description: 'A payment in flight is pending and is not waited on',
    expected: makeExpected({is_confirmed: false, is_pending: true}),
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(method(args), error, 'Got expected error');
    } else {
      strictSame(await method(args), expected, 'Got expected status');
    }

    return;
  });
});
