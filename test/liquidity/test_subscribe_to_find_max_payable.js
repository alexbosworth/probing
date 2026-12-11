const {promisify} = require('util');
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const {getChanInfoResponse} = require('./../fixtures');
const {getInfoResponse} = require('./../fixtures');
const {subscribeToFindMaxPayable} = require('./../../');

const getInfoRes = () => JSON.parse(JSON.stringify(getInfoResponse));
const nextTick = promisify(process.nextTick);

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

const tests = [
  {
    args: makeArgs({lnd: undefined}),
    description: 'A destination or a request is required',
    expected: {
      events: [{
        data: [400, 'ExpectedLndToFindMaxPayableAmount'],
        event: 'error',
      }],
    }
  },
  {
    args: makeArgs({max: 1e5}),
    description: 'A maximum payable amount is found',
    expected: {
      events: [
        {
          data: {tokens: 50000},
          event: 'evaluating',
        },
        {
          data: {
            maximum: 50001,
            route: {
              fee: 0,
              fee_mtokens: '0',
              hops: [{
                channel: '0x0x0',
                channel_capacity: 1,
                fee: 0,
                fee_mtokens: '0',
                forward: 50000,
                forward_mtokens: '50000000',
                public_key: 'a',
                timeout: 2,
              }],
              messages: undefined,
              mtokens: '50000000',
              payment: undefined,
              timeout: 2,
              tokens: 50000,
              total_mtokens: undefined,
            },
          },
          event: 'success',
        },
      ],
    },
  },
  {
    args: makeArgs({
      lnd: {
        ...makeArgs({}).lnd,
        router: {
          buildRoute: ({}, cbk) => cbk('err'),
          sendToRouteV2: ({}, cbk) => cbk(null, {
            failure: {code: 'TEMPORARY_CHANNEL_FAILURE'},
          }),
        },
      },
    }),
    description: 'A failure is emitted when no amount is payable',
    expected: {events: [{data: {}, event: 'failure'}]},
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      throws(() => subscribeToFindMaxPayable(args), error, 'Got error');
    } else {
      const events = [];
      const sub = subscribeToFindMaxPayable(args);

      [
        'error',
        'evaluating',
        'failure',
        'success',
      ]
        .forEach(event => sub.on(event, data => events.push({data, event})));

      // Wait for the subscription to finish
      await new Promise(resolve => {
        ['error', 'failure', 'success'].forEach(n => sub.once(n, resolve));
      });

      // Make sure that no listener to error doesn't cause an issue
      const sub2 = subscribeToFindMaxPayable(args);

      await nextTick();

      strictSame(events, expected.events, 'Got expected events');
    }

    return;
  });
});
