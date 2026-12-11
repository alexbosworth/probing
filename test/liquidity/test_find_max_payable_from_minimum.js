const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const findMaxPayable = require('./../../liquidity/find_max_payable');
const {getInfoResponse} = require('./../fixtures');

const bufferAsHex = buffer => buffer.toString('hex');
const getInfoRes = () => JSON.parse(JSON.stringify(getInfoResponse));
const {min} = Math;

// Make an LND object where probes fail with each code in turn, the last code
// repeating, and where probes without an expected payment identifier fail
const makeLnd = ({payment, sends}) => {
  const codes = sends || ['UNKNOWN_PAYMENT_HASH'];
  const probes = [];

  return {
    default: {
      deletePayment: ({}, cbk) => cbk(),
      getChanInfo: ({}, cbk) => cbk(null, {
        capacity: '1',
        chan_point: '1:1',
        channel_id: 1,
        node1_policy: {
          disabled: false,
          fee_base_msat: '1',
          fee_rate_milli_msat: '1',
          last_update: 1,
          max_htlc_msat: (21e8).toString(),
          min_htlc: '1',
          time_lock_delta: 1,
        },
        node1_pub: 'a',
        node2_policy: {
          disabled: false,
          fee_base_msat: '2',
          fee_rate_milli_msat: '2',
          last_update: 2,
          max_htlc_msat: (21e8).toString(),
          min_htlc: '2',
          time_lock_delta: 2,
        },
        node2_pub: 'b',
      }),
      getInfo: ({}, cbk) => cbk(null, getInfoRes()),
    },
    router: {
      buildRoute: ({}, cbk) => cbk('err'),
      sendToRouteV2: ({route}, cbk) => {
        const [finalHop] = route.hops.slice().reverse();

        const record = finalHop.mpp_record;

        const addr = !record ? undefined : bufferAsHex(record.payment_addr);

        // A probe without the expected payment identifier fails
        if (!!payment && addr !== payment) {
          return cbk(null, {failure: {code: 'TEMPORARY_CHANNEL_FAILURE'}});
        }

        probes.push(route);

        const code = codes[min(probes.length, codes.length) - 1];

        return cbk(null, {
          failure: {code, failure_source_index: route.hops.length},
        });
      },
    },
  };
};

// Make arguments to search up from a known minimum, with an emitter that
// notes the amounts that are evaluated
const makeArgs = overrides => {
  const evaluating = [];

  const args = {
    evaluating,
    cltv: 1,
    delay: 1,
    emitter: {emit: (event, {tokens}) => evaluating.push(tokens)},
    hops: [{channel: '0x0x0', public_key: 'a'}],
    lnd: makeLnd({}),
    max: 500000,
    minimum: 100000,
  };

  Object.keys(overrides).forEach(key => args[key] = overrides[key]);

  return args;
};

const makeExpected = overrides => {
  const expected = {
    evaluating: [100000, 500000],
    maximum: 500000,
    minimum_fee_mtokens: '0',
  };

  Object.keys(overrides).forEach(key => expected[key] = overrides[key]);

  return expected;
};

const tests = [
  {
    args: makeArgs({minimum: 0}),
    description: 'A known minimum must be positive',
    error: [400, 'ExpectedPositiveMinimumToFindMaxPayable'],
  },
  {
    args: makeArgs({}),
    description: 'A known minimum is probed exactly, then the most is tried',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      lnd: makeLnd({payment: '03'.repeat(32)}),
      payment: '03'.repeat(32),
    }),
    description: 'The most tried above a known minimum has the payment id',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      hops: [
        {channel: '0x0x0', public_key: 'b'},
        {channel: '0x0x1', public_key: 'a'},
      ],
    }),
    description: 'The route fee at a known minimum is returned',
    expected: makeExpected({minimum_fee_mtokens: '202'}),
  },
  {
    args: makeArgs({
      accuracy: 100000,
      lnd: makeLnd({
        sends: [
          'UNKNOWN_PAYMENT_HASH',
          'TEMPORARY_CHANNEL_FAILURE',
          'UNKNOWN_PAYMENT_HASH',
          'TEMPORARY_CHANNEL_FAILURE',
        ],
      }),
    }),
    description: 'The search from a known minimum is up to the most tried',
    expected: makeExpected({
      evaluating: [100000, 500000, 300000, 400000],
      maximum: 300000,
    }),
  },
  {
    args: makeArgs({
      accuracy: 100000,
      lnd: makeLnd({
        sends: ['UNKNOWN_PAYMENT_HASH', 'TEMPORARY_CHANNEL_FAILURE'],
      }),
    }),
    description: 'A known minimum is the maximum when nothing above it pays',
    expected: makeExpected({
      evaluating: [100000, 500000, 300000, 199999],
      maximum: 100000,
    }),
  },
  {
    args: makeArgs({max: 100000}),
    description: 'A known minimum that is also the most is probed once',
    expected: makeExpected({evaluating: [100000], maximum: 100000}),
  },
  {
    args: makeArgs({lnd: makeLnd({sends: ['TEMPORARY_CHANNEL_FAILURE']})}),
    description: 'A known minimum that does not pay has no maximum',
    expected: makeExpected({
      evaluating: [100000],
      maximum: 0,
      minimum_fee_mtokens: undefined,
    }),
  },
  {
    args: makeArgs({
      lnd: makeLnd({sends: ['UNKNOWN_PAYMENT_HASH', 'INCORRECT_CLTV_EXPIRY']}),
    }),
    description: 'Errors probing the most above a known minimum are returned',
    error: [503, 'UnexpectedErrorCode'],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(findMaxPayable(args), error, 'Got expected error');
    } else {
      const res = await findMaxPayable(args);

      // The amounts evaluated are checked with the maximum and its fee
      strictSame({
        evaluating: args.evaluating,
        maximum: res.maximum,
        minimum_fee_mtokens: res.minimum_fee_mtokens,
      },
      expected,
      'Got expected result');
    }

    return;
  });
});
