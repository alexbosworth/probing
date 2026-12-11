const EventEmitter = require('events');
const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const getOutcome = require('./../../payments/get_sent_payment_outcome');
const {makeRpcPayment} = require('./../fixtures');

const id = Buffer.alloc(32).toString('hex');
const laterMs = 20;
const notInitiatedErr = {details: `payment isn't initiated`};
const shortMs = 5;

// Make a payment that is in flight where the only HTLC failed
const makeStalled = () => {
  const code = 'TEMPORARY_CHANNEL_FAILURE';
  const payment = makeRpcPayment({id, status: 'IN_FLIGHT'});

  payment.htlcs.forEach(htlc => {
    htlc.failure = {code, failure_source_index: 1};
    htlc.status = 'FAILED';

    return;
  });

  return payment;
};

// Make an LND where tracking a payment emits events, some of them later
const makeLnd = ({emits}) => {
  return {
    router: {
      trackPaymentV2: ({}) => {
        const emitter = new EventEmitter();

        emitter.cancel = () => {};

        emits.forEach(({data, event, later}) => {
          const emit = () => emitter.emit(event, data);

          return !later ? process.nextTick(emit) : setTimeout(emit, laterMs);
        });

        return emitter;
      },
    },
  };
};

const makeArgs = ({emits, overrides}) => {
  const args = {id, lnd: makeLnd({emits: emits || []}), timeout_ms: shortMs};

  Object.keys(overrides || {}).forEach(key => args[key] = overrides[key]);

  return args;
};

const paymentData = status => ({
  data: makeRpcPayment({id, status}),
  event: 'data',
});

const tests = [
  {
    args: makeArgs({overrides: {id: undefined}}),
    description: 'A payment hash is required',
    error: [400, 'ExpectedPaymentHashToGetSentPaymentOutcome'],
  },
  {
    args: makeArgs({overrides: {lnd: undefined}}),
    description: 'LND is required',
    error: [400, 'ExpectedLndToGetSentPaymentOutcome'],
  },
  {
    args: makeArgs({overrides: {lnd: {}}}),
    description: 'An LND that can track payments is required',
    error: [400, 'ExpectedLndThatTracksPaymentsToGetSentPayment'],
  },
  {
    args: makeArgs({
      emits: [paymentData('SUCCEEDED')],
      overrides: {timeout_ms: undefined},
    }),
    description: 'A payment that settled has a payment',
    expected: {is_failed: false, secret: '01'.repeat(32)},
  },
  {
    args: makeArgs({emits: [paymentData('FAILED')]}),
    description: 'A payment that failed has a failure',
    expected: {is_failed: true, secret: undefined},
  },
  {
    args: makeArgs({emits: [{data: notInitiatedErr, event: 'error'}]}),
    description: 'A payment that LND has no record of has no outcome',
    expected: {is_failed: false, secret: undefined},
  },
  {
    args: makeArgs({emits: [{data: 'err', event: 'error'}]}),
    description: 'An error looking up the payment is returned',
    error: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
  },
  {
    args: makeArgs({emits: [{event: 'end'}]}),
    description: 'A lookup that ends without a result is an unknown outcome',
    error: [503, 'UnknownOutcomeOfPayment'],
  },
  {
    args: makeArgs({}),
    description: 'A payment that LND says nothing about times out',
    error: [503, 'TimedOutWaitingForOutcomeOfPayment'],
  },
  {
    args: makeArgs({
      emits: [
        paymentData('IN_FLIGHT'),
        {...paymentData('SUCCEEDED'), later: true},
      ],
    }),
    description: 'A payment in flight is waited on past the timeout',
    expected: {is_failed: false, secret: '01'.repeat(32)},
  },
  {
    args: makeArgs({emits: [{data: makeStalled(), event: 'data'}]}),
    description: 'A payment with nothing left in flight times out',
    error: [503, 'TimedOutWaitingForOutcomeOfPayment'],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(getOutcome(args), error, 'Got expected error');
    } else {
      const {failed, payment} = await getOutcome(args);

      const outcome = {
        is_failed: !!failed,
        secret: !payment ? undefined : payment.secret,
      };

      strictSame(outcome, expected, 'Got expected outcome');
    }

    return;
  });
});
