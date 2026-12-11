const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const {getInfoResponse} = require('./../fixtures');
const isRoutePayable = require('./../../routing/is_route_payable');

const bufferAsHex = buffer => buffer.toString('hex');
const getInfoRes = () => JSON.parse(JSON.stringify(getInfoResponse));

// Make arguments for a probe over a single channel, with overrides
const makeProbeArgs = ({overrides, sendToRouteV2}) => {
  const args = {
    channels: [{
      capacity: 1,
      destination: 'b',
      id: '0x0x0',
      policies: [
        {
          base_fee_mtokens: '1',
          cltv_delta: 1,
          fee_rate: 1,
          is_disabled: false,
          min_htlc_mtokens: '1',
          public_key: 'a',
        },
        {
          base_fee_mtokens: '2',
          cltv_delta: 2,
          fee_rate: 2,
          is_disabled: false,
          min_htlc_mtokens: '2',
          public_key: 'b',
        },
      ],
    }],
    cltv: 1,
    lnd: {
      default: {
        deletePayment: ({}, cbk) => cbk(),
        getInfo: ({}, cbk) => cbk(null, getInfoRes()),
      },
      router: {sendToRouteV2, buildRoute: ({}, cbk) => cbk('err')},
    },
    tokens: 1,
  };

  Object.keys(overrides || {}).forEach(key => args[key] = overrides[key]);

  return args;
};

// Fail a probe with an unknown payment hash from the end of the route
const unknownHashAtEnd = ({route}, cbk) => cbk(null, {
  failure: {
    code: 'UNKNOWN_PAYMENT_HASH',
    failure_source_index: route.hops.length,
  },
});

const tests = [
  {
    args: {},
    description: 'An array of channels for the route is required',
    error: [400, 'ExpectedArrayOfChannelsToTestRoutePayable'],
  },
  {
    args: {channels: []},
    description: 'A final cltv delta is required',
    error: [400, 'ExpectedFinalCltvDeltaToTestRoutePayable'],
  },
  {
    args: {channels: [], cltv: 1},
    description: 'LND object is required',
    error: [400, 'ExpectedLndToTestRoutePayable'],
  },
  {
    args: {channels: [], cltv: 1, lnd: {}},
    description: 'Tokens are required',
    error: [400, 'ExpectedMTokensOrTokensToTestRoutePayable'],
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '0x0x0',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getInfo: ({}, cbk) => cbk(null, getInfoRes()),
        },
        router: {
          buildRoute: ({}, cbk) => cbk('err'),
          sendToRouteV2: ({}, cbk) => cbk(null, {
            failure: {code: 'INCORRECT_CLTV_EXPIRY'},
          },
        )},
      },
      tokens: 1,
    },
    description: 'An incorrect CLTV is not expected',
    error: [503, 'UnexpectedErrorCode'],
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '0x0x0',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getInfo: ({}, cbk) => cbk(null, getInfoRes()),
        },
        router: {
          buildRoute: ({}, cbk) => cbk(null, {
            route: {
              hops: [{
                amt_to_forward_msat: '1',
                chan_id: '1',
                expiry: 1,
                fee_msat: '1',
                pub_key: 'b',
              }],
              total_amt: 1,
              total_amt_msat: '1',
              total_fees: '1',
              total_fees_msat: '1',
              total_time_lock: 1,
            },
          }),
          sendToRouteV2: ({}, cbk) => setTimeout(() => cbk('err'), 10),
        },
      },
      timeout: 1,
      tokens: 1,
    },
    description: 'Errors means payment is not possible',
    expected: {is_payable: false},
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '0x0x0',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getInfo: ({}, cbk) => cbk(null, getInfoRes()),
        },
        router: {
          buildRoute: ({}, cbk) => cbk('err'),
          sendToRouteV2: ({route}, cbk) => cbk(null, {
            failure: {
              code: 'UNKNOWN_PAYMENT_HASH',
              failure_source_index: route.hops.length,
            },
          },
        )},
      },
      tokens: 1,
    },
    description: 'Unknown hash means payment is possible',
    expected: {is_payable: true},
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '0x0x0',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {default: {getInfo: ({}, cbk) => cbk(null, getInfoRes())}},
      tokens: 1,
    },
    description: 'Invoice is not payable',
    expected: {is_payable: false},
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '0x0x0',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getInfo: ({}, cbk) => cbk(null, getInfoRes()),
        },
        router: {
          buildRoute: ({}, cbk) => cbk('err'),
          sendToRouteV2: ({route}, cbk) => {
            const [finalHop] = route.hops.slice().reverse();

            const record = finalHop.mpp_record;

            // A probe has the payment identifier with itself as the total
            const addr = bufferAsHex(record.payment_addr);
            const isTotal = record.total_amt_msat === '1000';

            const isExpected = addr === '03'.repeat(32) && isTotal;

            const code = isExpected ? 'UNKNOWN_PAYMENT_HASH' : 'TEMP_FAILURE';

            return cbk(null, {
              failure: {code, failure_source_index: route.hops.length},
            });
          },
        },
      },
      payment: '03'.repeat(32),
      tokens: 1,
    },
    description: 'A probe can carry a payment identifier',
    expected: {is_payable: true},
  },
  {
    args: {
      channels: [{
        capacity: 1,
        destination: 'b',
        id: '1x1x1',
        policies: [
          {
            base_fee_mtokens: '1',
            cltv_delta: 1,
            fee_rate: 1,
            is_disabled: false,
            min_htlc_mtokens: '1',
            public_key: 'a',
          },
          {
            base_fee_mtokens: '2',
            cltv_delta: 2,
            fee_rate: 2,
            is_disabled: false,
            min_htlc_mtokens: '2',
            public_key: 'b',
          },
        ],
      }],
      cltv: 1,
      lnd: {
        default: {
          deletePayment: ({}, cbk) => cbk(),
          getInfo: ({}, cbk) => cbk(null, getInfoRes()),
        },
        router: {
          // LND picks some channel to the peer when no channel is specified
          buildRoute: ({outgoing_chan_id}, cbk) => cbk(null, {
            route: {
              hops: [{
                amt_to_forward_msat: '1',
                chan_id: outgoing_chan_id || '1',
                expiry: 1,
                fee_msat: '1',
                pub_key: 'b',
              }],
              total_amt: 1,
              total_amt_msat: '1',
              total_fees: '1',
              total_fees_msat: '1',
              total_time_lock: 1,
            },
          }),
          sendToRouteV2: ({route}, cbk) => cbk(null, {
            failure: {
              code: 'UNKNOWN_PAYMENT_HASH',
              failure_source_index: route.hops.length,
            },
          }),
        },
      },
      tokens: 1,
    },
    description: 'The route is built out through the first hop channel',
    expected: {channel: '1x1x1'},
  },
  {
    args: makeProbeArgs({
      sendToRouteV2: ({}, cbk) => cbk(null, {
        failure: {code: 'UNKNOWN_PAYMENT_HASH', failure_source_index: 0},
      }),
    }),
    description: 'Unknown hash from before the end is not payable',
    expected: {is_payable: false},
  },
  {
    args: makeProbeArgs({
      sendToRouteV2: ({}, cbk) => cbk(null, {preimage: Buffer.alloc(32)}),
    }),
    description: 'A probe that does not fail is not payable',
    expected: {is_payable: false},
  },
  {
    args: makeProbeArgs({
      overrides: {max_timeout_height: 2},
      sendToRouteV2: unknownHashAtEnd,
    }),
    description: 'A route within the max timeout height is payable',
    expected: {is_payable: true},
  },
  {
    args: makeProbeArgs({
      overrides: {max_timeout_height: 1},
      sendToRouteV2: unknownHashAtEnd,
    }),
    description: 'A route over the max timeout height is not probed',
    error: [503, 'ExceededMaxTimeoutHeight', {timeout: 2}],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(isRoutePayable(args), error, 'Got expected error');
    } else if (!!expected.channel) {
      const {route} = await isRoutePayable(args);

      const [firstHop] = route.hops;

      strictSame(firstHop.channel, expected.channel, 'Got first hop channel');
    } else {
      const payable = await isRoutePayable(args);

      strictSame(payable.is_payable, expected.is_payable, 'Got is_payable');
    }

    return;
  });
});
