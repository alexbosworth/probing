const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const findMaxPayable = require('./../../liquidity/find_max_payable');
const {getInfoResponse} = require('./../fixtures');

const bufferAsHex = buffer => buffer.toString('hex');
const getInfoRes = () => JSON.parse(JSON.stringify(getInfoResponse));
const {min} = Math;

const makeArgs = overrides => {
  const args = {
    cltv: 1,
    delay: 1,
    hops: [{channel: '0x0x0', public_key: 'a'}],
    emitter: {emit: () => {}},
    lnd: {
      default: {
        deletePayment: ({}, cbk) => cbk(),
        getChanInfo: ({channel}, cbk) => cbk(null, {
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
          return cbk(null, {
            failure: {
              code: 'UNKNOWN_PAYMENT_HASH',
              failure_source_index: route.hops.length,
            },
          });
        },
      },
    },
    max: 1e6,
  };

  Object.keys(overrides).forEach(key => args[key] = overrides[key]);

  return args;
};

const makeLnd = ({payment, policies, sends}) => {
  let chanInfoCalls = 0;
  let sendCalls = 0;

  return {
    default: {
      deletePayment: ({}, cbk) => cbk(),
      getChanInfo: ({channel}, cbk) => {
        const [node1, node2] = (policies || [])[chanInfoCalls++] || [];

        return cbk(null, {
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
            ...node1,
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
            ...node2,
          },
          node2_pub: 'b',
        });
      },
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

        const codes = sends || ['UNKNOWN_PAYMENT_HASH'];

        const code = codes[min(sendCalls++, codes.length - 1)];

        return cbk(null, {
          failure: {code, failure_source_index: route.hops.length},
        });
      },
    },
  };
};

const tests = [
  {
    args: makeArgs({accuracy: -1}),
    description: 'A positive accuracy is required',
    error: [400, 'ExpectedPositiveAccuracyToFindMaxPayable'],
  },
  {
    args: makeArgs({cltv: undefined}),
    description: 'A final cltv is required',
    error: [400, 'ExpectedFinalCltvToFindMaxPayable'],
  },
  {
    args: makeArgs({hops: undefined}),
    description: 'Hops are required',
    error: [400, 'ExpectedArrayOfHopsToFindMaxPayable'],
  },
  {
    args: makeArgs({hops: [{}]}),
    description: 'Hops require channels',
    error: [400, 'ExpectedChannelsInHopsToFindMaxPayable'],
  },
  {
    args: makeArgs({hops: [{channel: '0x0x0'}]}),
    description: 'Hops require public keys',
    error: [400, 'ExpectedPublicKeyInHopsToFindMaxPayable'],
  },
  {
    args: makeArgs({emitter: undefined}),
    description: 'Emitter is required to find max routable',
    error: [400, 'ExpectedEmitterToFindMaxPayable'],
  },
  {
    args: makeArgs({lnd: undefined}),
    description: 'LND is required to find max routable',
    error: [400, 'ExpectedLndToFindMaxPayableAmount'],
  },
  {
    args: makeArgs({max: undefined}),
    description: 'Max limit is required to find max routable',
    error: [400, 'ExpectedMaxLimitTokensToFindMaxPayable'],
  },
  {
    args: {
      cltv: 1,
      hops: [{channel: '0x0x0', public_key: 'a'}],
      lnd: {default: {getChanInfo: ({channel}, cbk) => cbk('err')}},
      emitter: {emit: () => {}},
      max: 1e6,
    },
    description: 'Get channel errors are passed back',
    error: [503, 'UnexpectedGetChannelInfoError', {err: 'err'}],
  },
  {
    args: makeArgs({}),
    description: 'Get maximum finds rough maximum',
    expected: {maximum: 999000},
  },
  {
    args: makeArgs({
      lnd: makeLnd({payment: '03'.repeat(32)}),
      payment: '03'.repeat(32),
    }),
    description: 'Get maximum probes with the payment identifier',
    expected: {maximum: 999000},
  },
  {
    args: makeArgs({accuracy: 100000}),
    description: 'Get maximum finds a maximum to a specified accuracy',
    expected: {maximum: 999000},
  },
  {
    args: {
      cltv: 1,
      delay: 1,
      hops: [{channel: '0x0x0', public_key: 'a'}],
      emitter: {emit: () => {}},
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getChanInfo: ({channel}, cbk) => cbk(null, {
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
          getInfo: ({}, cbk) => cbk('err'),
        },
        router: {
          sendToRouteV2: ({route}, cbk) => cbk(null, {
            failure: {
              code: 'UNKNOWN_PAYMENT_HASH',
              failure_source_index: route.hops.length,
            },
          }),
        },
      },
      max: 1e6,
    },
    description: 'Get maximum reports back wallet info errors',
    error: [503, 'GetWalletInfoErr', {err: 'err'}],
  },
  {
    args: {
      cltv: 1,
      delay: 1,
      hops: [{channel: '0x0x0', public_key: 'a'}],
      emitter: {emit: () => {}},
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getChanInfo: ({channel}, cbk) => cbk(null, {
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
          sendToRouteV2: ({}, cbk) => cbk(null, {
            failure: {code: 'TEMPORARY_CHANNEL_FAILURE'},
          }),
        },
      },
      max: 1e6,
    },
    description: 'Get maximum fails to find any route',
    expected: {},
  },
  {
    args: makeArgs({delay: undefined, lnd: makeLnd({}), max: 1}),
    description: 'A default attempt delay is used when no delay is specified',
    expected: {maximum: 1},
  },
  {
    args: makeArgs({
      lnd: makeLnd({sends: ['UNKNOWN_PAYMENT_HASH', 'INCORRECT_CLTV_EXPIRY']}),
    }),
    description: 'Errors probing the route while searching are returned',
    error: [503, 'UnexpectedErrorCode'],
  },
  {
    args: makeArgs({
      lnd: makeLnd({
        sends: ['UNKNOWN_PAYMENT_HASH', 'TEMPORARY_CHANNEL_FAILURE'],
      }),
    }),
    description: 'No payable amount is found after a minimal amount is payable',
    expected: {},
  },
  {
    args: makeArgs({
      lnd: makeLnd({policies: [[], [{fee_base_msat: '3'}]]}),
    }),
    description: 'A change in the first base fee is an error',
    error: [503, 'FeeIncreasedOnChannel', {id: '0x0x0'}],
  },
  {
    args: makeArgs({
      lnd: makeLnd({policies: [[], [{}, {fee_base_msat: '3'}]]}),
    }),
    description: 'A change in the second base fee is an error',
    error: [503, 'FeeIncreasedOnChannel', {id: '0x0x0'}],
  },
  {
    args: makeArgs({
      lnd: makeLnd({policies: [[], [{fee_rate_milli_msat: '3'}]]}),
    }),
    description: 'An increase in the first fee rate is an error',
    error: [503, 'FeeIncreasedOnChannel', {id: '0x0x0'}],
  },
  {
    args: makeArgs({
      lnd: makeLnd({policies: [[], [{}, {fee_rate_milli_msat: '3'}]]}),
    }),
    description: 'An increase in the second fee rate is an error',
    error: [503, 'FeeIncreasedOnChannel', {id: '0x0x0'}],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(findMaxPayable(args), error, 'Got expected error');
    } else if (expected.maximum) {
      const {maximum} = await findMaxPayable(args);

      strictSame(maximum > expected.maximum - 100000, true, 'Got maximum');
    } else {
      const {maximum} = await findMaxPayable(args);

      strictSame(maximum, Number(), 'Max payable is zero');
    }

    return;
  });
});
