const EventEmitter = require('events');
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const {getInfoResponse} = require('./../fixtures');
const {makePaymentRequest} = require('./../fixtures');
const {makeRpcPayment} = require('./../fixtures');
const {subscribeToStreamingPay} = require('./../../');

const bigMaxHtlc = '100000000000';
const bufferAsHex = buffer => buffer.toString('hex');
const bufferedCltvDelta = 43;
const bufferedTimeout = 44;
const destination = makePaymentRequest({}).destination;
const getInfoRes = () => JSON.parse(JSON.stringify(getInfoResponse));
const idFor = n => Buffer.alloc(32, n).toString('hex');
const isoDate = ms => new Date(ms).toISOString();
const mid = `02${'33'.repeat(32)}`;
const nextImmediate = () => new Promise(resolve => setImmediate(resolve));
const {nextTick} = process;
const nothingPaid = {fee_mtokens: '0', mtokens: '0'};
const notInitiatedErr = {details: `payment isn't initiated`};
const otherDestination = makePaymentRequest({key: 1}).destination;
const payment = '03'.repeat(32);
const relay = `02${'22'.repeat(32)}`;
const requestFor = ({id, mtokens}) => makePaymentRequest({
  mtokens,
  payment,
  id: idFor(id),
}).request;
const shortLifetimeMs = 2000;
const slowResponseMs = 2500;
const smallMaxHtlc = '150000000';
const stoppedAt = Date.UTC(2026, 0, 1);
const sumOf = arr => arr.reduce((a, b) => a + BigInt(b), BigInt(Number()));
const us = `02${'12'.repeat(32)}`;
const waitForEnd = sub => new Promise(resolve => {
  return ['error', 'success'].forEach(event => sub.once(event, resolve));
});

// Channels in the mock graph, keyed by their numeric channel id
const channels = {
  '1': {from: us, max_htlc_msat: smallMaxHtlc, to: destination},
  '2': {from: us, max_htlc_msat: bigMaxHtlc, to: relay},
  '3': {from: relay, max_htlc_msat: smallMaxHtlc, to: destination},
  '4': {
    fee_rate_milli_msat: '1000',
    from: relay,
    max_htlc_msat: smallMaxHtlc,
    to: destination,
  },
  '5': {
    fee_base_msat: '10000',
    fee_rate_milli_msat: '400',
    from: relay,
    max_htlc_msat: smallMaxHtlc,
    to: destination,
  },
  '6': {accepts: '0', from: us, max_htlc_msat: smallMaxHtlc, to: destination},
  '7': {
    from: us,
    is_fee_rising: true,
    max_htlc_msat: smallMaxHtlc,
    to: destination,
  },
  '8': {from: us, is_missing: true, to: destination},
  '9': {
    from: us,
    max_htlc_msat: smallMaxHtlc,
    probe_failure: 'INCORRECT_CLTV_EXPIRY',
    to: destination,
  },
  '10': {from: us, max_htlc_msat: smallMaxHtlc, to: otherDestination},
  '11': {from: us, max_htlc_msat: bigMaxHtlc, to: destination},
  '12': {
    accepts: '120000000',
    from: us,
    max_htlc_msat: bigMaxHtlc,
    to: destination,
  },
  '13': {from: us, is_missing: true, to: destination},
};

const direct = [{channel: '0x0x1', public_key: destination}];
const hinted = [{channel: '0x0x8', public_key: destination}];
const hintsFor = channel => [[
  {public_key: us},
  {
    channel,
    base_fee_mtokens: '0',
    cltv_delta: 40,
    fee_rate: 0,
    public_key: destination,
  },
]];
const other = [{channel: '0x0x10', public_key: otherDestination}];
const unlimited = [{channel: '0x0x11', public_key: destination}];
const viaRelay = channel => [
  {channel: '0x0x2', public_key: relay},
  {channel, public_key: destination},
];

// Hints through private channels 8 then 13, and a later update for 13 alone
const privateHints = [[
  {public_key: relay},
  {
    base_fee_mtokens: '0',
    channel: '0x0x8',
    cltv_delta: 40,
    fee_rate: 0,
    public_key: mid,
  },
  {
    base_fee_mtokens: '0',
    channel: '0x0x13',
    cltv_delta: 40,
    fee_rate: 0,
    public_key: destination,
  },
]];
const updatedHints = [[
  {public_key: mid},
  {
    base_fee_mtokens: '1000',
    channel: '0x0x13',
    cltv_delta: 40,
    fee_rate: 0,
    public_key: destination,
  },
]];
const viaPrivate = [
  {channel: '0x0x2', public_key: relay},
  {channel: '0x0x8', public_key: mid},
  {channel: '0x0x13', public_key: destination},
];

// Make an LND object that answers probes and payment lookups
const makeLnd = ({limit, outcomes, prior, state}) => {
  let feeRises = Number();
  let lookups = Number();
  let resolved = Number();

  return {
    default: {
      deletePayment: ({}, cbk) => cbk(),
      getChanInfo: (args, cbk) => {
        const channel = channels[args.chan_id];

        // Exit early when the channel is not in the graph
        if (!!channel.is_missing) {
          return cbk('err');
        }

        const baseFee = !!channel.is_fee_rising ? String(++feeRises) : '0';

        return cbk(null, {
          capacity: '100000000',
          chan_point: '1:1',
          channel_id: args.chan_id,
          node1_policy: {
            disabled: false,
            fee_base_msat: channel.fee_base_msat || baseFee,
            fee_rate_milli_msat: channel.fee_rate_milli_msat || '0',
            last_update: 1,
            max_htlc_msat: channel.max_htlc_msat,
            min_htlc: '1',
            time_lock_delta: 40,
          },
          node1_pub: channel.from,
          node2_policy: {
            disabled: false,
            fee_base_msat: '0',
            fee_rate_milli_msat: '0',
            last_update: 1,
            max_htlc_msat: channel.max_htlc_msat,
            min_htlc: '1',
            time_lock_delta: 40,
          },
          node2_pub: channel.to,
        });
      },
      getInfo: ({}, cbk) => cbk(null, getInfoRes()),
      listChannels: ({}, cbk) => {
        return !!state.is_list_channels_failing ? cbk('err') : cbk(null, {
          channels: [],
        });
      },
    },
    router: {
      buildRoute: ({}, cbk) => cbk('err'),
      sendToRouteV2: ({route}, cbk) => {
        const [finalHop] = route.hops.slice().reverse();

        const record = finalHop.mpp_record;

        const addr = !record ? undefined : bufferAsHex(record.payment_addr);

        // Note the payment identifier each probe carries
        state.probed_with.push(addr);

        const hopChannels = route.hops.map(n => channels[n.chan_id]);

        const [failing] = hopChannels.filter(n => !!n.probe_failure);

        // Exit early when a channel fails probes with a specific failure
        if (!!failing) {
          return cbk(null, {failure: {code: failing.probe_failure}});
        }

        const isTooBig = hopChannels.some(channel => {
          if (channel.accepts === undefined) {
            return false;
          }

          const delivering = BigInt(finalHop.amt_to_forward_msat);

          return delivering > BigInt(channel.accepts);
        });

        if (!!isTooBig) {
          return cbk(null, {failure: {code: 'TEMPORARY_CHANNEL_FAILURE'}});
        }

        return cbk(null, {
          failure: {
            code: 'UNKNOWN_PAYMENT_HASH',
            failure_source_index: route.hops.length,
          },
        });
      },
      trackPaymentV2: args => {
        const emitter = new EventEmitter();
        const id = bufferAsHex(args.payment_hash);

        emitter.cancel = () => {};

        // Before a payment is made there is only a record of a prior payment
        if (state.sent.length === resolved) {
          state.checked.push(id);

          nextTick(() => {
            // Exit early when there is no prior payment to the hash
            if (!prior) {
              return emitter.emit('error', notInitiatedErr);
            }

            // Exit early when looking up a prior payment fails
            if (prior === 'error') {
              return emitter.emit('error', 'err');
            }

            return emitter.emit('data', makeRpcPayment({id, status: prior}));
          });

          return emitter;
        }

        const hiddenLimit = !limit ? undefined : BigInt(limit);
        const listed = (outcomes || [])[lookups++] || 'confirmed';
        const sent = state.sent.find(n => n.id === id);

        // A destination with a hidden limit rejects payments above it
        const isAbove = !!hiddenLimit && BigInt(sent.delivered) > hiddenLimit;

        const outcome = isAbove ? 'invalid' : listed;

        if (isAbove) {
          state.refused.push(sent.delivered);
        }

        // A payment that is not in flight has its final outcome
        if (outcome !== 'pending') {
          resolved++;
        }

        nextTick(() => {
          switch (outcome) {
          case 'error':
            return emitter.emit('error', 'err');

          case 'failed':
            return emitter.emit('data', makeRpcPayment({
              id,
              status: 'FAILED',
            }));

          case 'invalid':
            return emitter.emit('data', makeRpcPayment({
              id,
              is_invalid_payment: true,
              status: 'FAILED',
            }));

          case 'not_found':
            return emitter.emit('error', notInitiatedErr);

          case 'pending':
            return emitter.emit('data', makeRpcPayment({
              id,
              status: 'IN_FLIGHT',
              value_msat: sent.delivered,
            }));

          default:
            state.settled.push(sent.delivered);

            return emitter.emit('data', makeRpcPayment({
              id,
              fee_msat: sent.route.fee_mtokens,
              status: 'SUCCEEDED',
              value_msat: sent.delivered,
            }));
          }
        });

        return emitter;
      },
    },
  };
};

// Make a listener for invoice requests
const makeInvoiceListener = args => {
  return ({mtokens}, state, cbk) => {
    const index = state.asked.length - [mtokens].length;

    const delay = index === args.slow_index ? slowResponseMs : Number();

    // A slow service answers after a delay
    const respond = res => {
      return !delay ? cbk(null, res) : setTimeout(() => cbk(null, res), delay);
    };

    // Exit early with a custom response
    if (!!args.responses && !!args.responses[index]) {
      return respond(args.responses[index]);
    }

    const serviceMax = !args.service_max ? undefined : args.service_max({
      index,
      paid: state.sent.length,
    });

    // The service turns down amounts above its limit
    if (!!serviceMax && BigInt(mtokens) > BigInt(serviceMax)) {
      state.too_high++;

      return respond({is_amount_too_high: true});
    }

    const invoiceMax = args.invoice_max;

    const isCapped = !!invoiceMax && BigInt(mtokens) > BigInt(invoiceMax);

    const amount = BigInt(isCapped ? invoiceMax : mtokens);
    const createdAt = Date.now();
    const id = idFor(index);
    const isShortLived = !!args.short_lived && args.short_lived({index});
    const shaved = BigInt(args.shave_mtokens || Number()) * BigInt(index);

    // A short lived invoice expires soon after it is made
    const expiresAt = createdAt + shortLifetimeMs;

    const {request} = makePaymentRequest({
      payment,
      cltv_delta: !!args.cltv_deltas ? args.cltv_deltas[index] : undefined,
      created_at: isShortLived ? isoDate(createdAt) : undefined,
      expires_at: isShortLived ? isoDate(expiresAt) : undefined,
      id: !!args.is_same_id ? undefined : id,
      key: !!args.keys ? args.keys[index] : undefined,
      mtokens: (amount - shaved).toString(),
      routes: !!args.routes ? args.routes({index}) : undefined,
    });

    return respond({request});
  };
};

// Make a listener for route requests
const makeRouteListener = ({routes}) => {
  return (args, state, cbk) => {
    const index = state.routes.length - [args].length;

    const hops = routes[Math.min(index, routes.length - [routes].length)];

    return cbk(null, {route: !!hops ? {hops} : undefined});
  };
};

// Make a listener for payment requests
const makePaymentListener = ({errors}) => {
  return ({id, route}, state, cbk) => {
    const index = state.sent.length - [id].length;

    return cbk((errors || [])[index]);
  };
};

const makeArgs = overrides => {
  const args = {
    evaluation_delay_ms: 1,
    lnd: {},
    max_fee_rate: 500,
    mtokens: '100000000',
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

// Make what a stream is expected to do, by default one round that pays the
// first invoice, with how the stream ends given by each test
const makeExpected = overrides => {
  const expected = {
    asked: ['100000000'],
    destinations: undefined,
    error: undefined,
    evaluating: 1,
    ids: [idFor(0)],
    is_announced: true,
    is_cltv_buffered: true,
    is_probe_identified: true,
    paid: ['100000000'],
    refused: [],
    routes: 1,
    success: undefined,
    too_high: 0,
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

// Make the scenario of a stream test, by default one round that pays it all
const makeScenario = overrides => {
  const scenario = {
    args: makeArgs({}),
    fails_above: undefined,
    invoice: makeInvoiceListener({}),
    is_list_channels_failing: false,
    note_error: err => err,
    on_route: () => {},
    on_start: () => {},
    outcomes: [],
    payment: makePaymentListener({}),
    prior: undefined,
    route: makeRouteListener({routes: [direct]}),
    unheard: [],
    wait_for_end: waitForEnd,
  };

  Object.keys(overrides).forEach(k => scenario[k] = overrides[k]);

  return scenario;
};

// Note what a stream did, from the state that it ended with
const noteStream = ({scenario, state}) => {
  const announcedFees = sumOf(state.announced.map(n => n.fee_mtokens));
  const announcedPaid = sumOf(state.announced.map(n => n.mtokens));
  const [,, details] = state.error || [];
  const isElsewhere = state.destinations.some(n => n !== destination);

  // Totals are reported as the stream ends, and taken as nothing if unheard
  const totals = details || state.success || nothingPaid;

  // Payments that settled are announced with what LND reports
  const announcedChecks = [
    announcedFees.toString() === totals.fee_mtokens,
    announcedPaid.toString() === totals.mtokens,
    ...state.announced.map(n => !!n.id && !!n.secret),
  ];

  // The final CLTV delta has a buffer for routes and for payments
  const bufferChecks = [
    ...state.routes.map(n => n.cltv_delta === bufferedCltvDelta),
    ...state.timeouts.map(n => n === bufferedTimeout),
  ];

  // Route searches and probes carry the payment identifier, there is a probe
  // for each evaluation, and the minimum that a search probes is the total
  const identityChecks = [
    state.probed_with.length === state.evaluating,
    ...state.probed_with.map(n => n === payment),
    ...state.routes.map(n => n.payment === payment),
    ...state.routes.map(n => n.total_mtokens === n.mtokens),
  ];

  return {
    asked: state.asked,
    // Destinations of route searches are listed when one went elsewhere
    destinations: isElsewhere ? state.destinations : undefined,
    error: scenario.note_error(state.error),
    evaluating: state.evaluating,
    ids: state.ids,
    is_announced: announcedChecks.every(n => n),
    is_cltv_buffered: bufferChecks.every(n => n),
    is_probe_identified: identityChecks.every(n => n),
    paid: state.paid,
    refused: state.refused,
    routes: state.routes.length,
    success: state.success,
    too_high: state.too_high,
  };
};

// Run the stream of a test until it ends, and note what it did
const observeStream = async ({scenario, timers}) => {
  const state = {
    announced: [],
    asked: [],
    checked: [],
    destinations: [],
    error: undefined,
    evaluating: Number(),
    ids: [],
    is_list_channels_failing: scenario.is_list_channels_failing,
    paid: [],
    probed_with: [],
    refused: [],
    routes: [],
    sent: [],
    settled: [],
    success: undefined,
    timeouts: [],
    too_high: Number(),
  };

  // A test can stop the clock so that time only passes when the test says so
  scenario.on_start(timers);

  const lnd = makeLnd({
    state,
    limit: scenario.fails_above,
    outcomes: scenario.outcomes,
    prior: scenario.prior,
  });

  const sub = subscribeToStreamingPay({...scenario.args, lnd});

  // Events are noted as they happen and requests are answered by the test
  const listeners = {
    error: err => state.error = err,
    evaluating: () => state.evaluating++,
    paid: settled => state.announced.push(settled),
    success: res => state.success = res,
    waiting_for_invoice: ({mtokens}, cbk) => {
      state.asked.push(mtokens);

      return scenario.invoice({mtokens}, state, cbk);
    },
    waiting_for_payment: ({id, route}, cbk) => {
      const delivered = BigInt(route.mtokens) - BigInt(route.fee_mtokens);
      const [finalHop] = route.hops.slice().reverse();

      state.ids.push(id);
      state.paid.push(delivered.toString());
      state.sent.push({id, route, delivered: delivered.toString()});
      state.timeouts.push(finalHop.timeout);

      return scenario.payment({id, route}, state, cbk);
    },
    waiting_for_route: (args, cbk) => {
      state.destinations.push(args.destination);
      state.routes.push(args);

      // Time can pass on a stopped clock while a route is found
      scenario.on_route(timers);

      return scenario.route(args, state, cbk);
    },
  };

  // A test can leave events of the stream without a listener
  Object.keys(listeners)
    .filter(event => !scenario.unheard.includes(event))
    .forEach(event => sub.on(event, listeners[event]));

  await scenario.wait_for_end(sub);

  return noteStream({scenario, state});
};

const tests = [
  {
    args: makeArgs({lnd: null}),
    description: 'LND is required',
    error: [400, 'ExpectedAuthenticatedLndToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({max_fee_rate: undefined}),
    description: 'A max fee rate is required',
    error: [400, 'ExpectedMaxFeeRateToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({max_fee_rate: -1}),
    description: 'A non-negative max fee rate is required',
    error: [400, 'ExpectedMaxFeeRateToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({min_shard_mtokens: 'foo'}),
    description: 'A valid minimum shard is required',
    error: [400, 'ExpectedValidMinShardMtokensToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({min_shard_mtokens: '100000500'}),
    description: 'A minimum shard in whole tokens is required',
    error: [
      400,
      'ExpectedWholeTokensMinShardMtokensToSubscribeToStreamingPay',
    ],
  },
  {
    args: makeArgs({min_shard_mtokens: '0'}),
    description: 'A minimum shard of at least one token is required',
    error: [
      400,
      'ExpectedWholeTokensMinShardMtokensToSubscribeToStreamingPay',
    ],
  },
  {
    args: makeArgs({mtokens: undefined}),
    description: 'Millitokens to pay are required',
    error: [400, 'ExpectedMtokensToPayToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({mtokens: '99999999'}),
    description: 'Millitokens to pay must be at least the minimum shard',
    error: [400, 'ExpectedMtokensAtLeastMinShardToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({max_shard_mtokens: 'foo'}),
    description: 'A valid maximum shard is required',
    error: [400, 'ExpectedValidMaxShardMtokensToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({max_shard_mtokens: '99999999'}),
    description: 'The maximum shard must be at least the minimum shard',
    error: [400, 'ExpectedMaxShardAtLeastMinShardToSubscribeToStreamingPay'],
  },
  {
    args: makeArgs({max_timeout_height: 0}),
    description: 'A max timeout height must be a height',
    error: [400, 'ExpectedValidMaxTimeoutHeightToSubscribeToStreamingPay'],
  },
  {
    description: 'One round pays everything, reusing the first invoice',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({}),
  },
  {
    description: 'Several rounds end in success with a remainder below min',
    expected: makeExpected({
      asked: ['330000000', '150000000', '150000000'],
      evaluating: 4,
      ids: [idFor(1), idFor(2)],
      paid: ['150000000', '150000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '300000000'},
    }),
    scenario: makeScenario({args: makeArgs({mtokens: '330000000'})}),
  },
  {
    description: 'A remainder below two minimums is paid in one payment',
    expected: makeExpected({
      asked: ['199000000'],
      evaluating: 2,
      paid: ['199000000'],
      success: {fee_mtokens: '0', mtokens: '199000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '199000000'}),
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'A maximum shard limits payments and the probes for them',
    expected: makeExpected({
      asked: ['100000000', '100000000'],
      evaluating: 2,
      ids: [idFor(0), idFor(1)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '200000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({max_shard_mtokens: '100000000', mtokens: '250000000'}),
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'An invoice for less than asked is paid as it is and reused',
    expected: makeExpected({
      asked: ['250000000', '150000000'],
      evaluating: 4,
      ids: [idFor(0), idFor(1)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '200000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '250000000'}),
      invoice: makeInvoiceListener({invoice_max: '100000000'}),
    }),
  },
  {
    description: 'An invoice for more than asked is an error',
    expected: makeExpected({
      error: [503, 'UnexpectedInvoiceAmount', {
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({
        responses: [{request: makePaymentRequest({
          payment,
          mtokens: '100000001',
        }).request}],
      }),
    }),
  },
  {
    description: 'An expired invoice is an error',
    expected: makeExpected({
      error: [503, 'InvalidInvoice', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'ExpectedUnexpiredPaymentRequest',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({
        responses: [{request: makePaymentRequest({
          payment,
          created_at: '2019-12-31T00:00:00.000Z',
          expires_at: '2020-01-01T00:00:00.000Z',
        }).request}],
      }),
    }),
  },
  {
    description: 'An invoice that expires during a slow search is not paid',
    expected: makeExpected({
      asked: [
        '400000000',
        '150000000',
        '75000000',
        '112500000',
        '93750000',
        '84375000',
        '75000000',
      ],
      error: [503, 'NoRouteFound', {fee_mtokens: '0', mtokens: '75000000'}],
      evaluating: 4,
      ids: [idFor(6)],
      paid: ['75000000'],
      routes: 3,
      too_high: 4,
    }),
    scenario: makeScenario({
      args: makeArgs({min_shard_mtokens: '10000000', mtokens: '400000000'}),
      invoice: makeInvoiceListener({
        service_max: ({index}) => !index ? undefined : '75000000',
        short_lived: ({index}) => index === 2,
        slow_index: 3,
      }),
      route: makeRouteListener({routes: [direct, direct, null]}),
    }),
  },
  {
    description: 'Invoices that expire before they are paid end the stream',
    expected: makeExpected({
      asked: ['300000000', '300000000', '300000000'],
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 6,
      ids: [],
      paid: [],
      routes: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '300000000'}),
      invoice: makeInvoiceListener({short_lived: () => true}),
      route: makeRouteListener({
        routes: [unlimited, unlimited, unlimited, null],
      }),
    }),
  },
  {
    description: 'Invoices expiring between rounds count across destinations',
    expected: makeExpected({
      asked: ['150000000', '150000000', '150000000', '150000000'],
      destinations: [destination, otherDestination, destination],
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 6,
      ids: [],
      paid: [],
      routes: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '150000000'}),
      invoice: makeInvoiceListener({
        keys: [0, 1, 0, 1],
        short_lived: () => true,
      }),
      // Stop the clock so that time only passes while routes are found
      on_route: timers => timers.tick(shortLifetimeMs),
      on_start: timers => timers.enable({apis: ['Date'], now: stoppedAt}),
      route: makeRouteListener({routes: [direct, other, direct, null]}),
    }),
  },
  {
    description: 'An invoice with an already paid payment hash is an error',
    expected: makeExpected({
      asked: ['200000000', '100000000'],
      error: [503, 'InvalidInvoice', {
        fee_mtokens: '0',
        mtokens: '100000000',
        reason: 'ExpectedUnpaidPaymentHashInPaymentRequest',
      }],
      evaluating: 3,
      ids: [makePaymentRequest({}).id],
      routes: 2,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '200000000'}),
      invoice: makeInvoiceListener({
        invoice_max: '100000000',
        is_same_id: true,
      }),
    }),
  },
  {
    description: 'An invoice that cannot be decoded is an error',
    expected: makeExpected({
      error: [503, 'InvalidInvoice', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'FailedToParsePaymentRequestInInvoice',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({responses: [{request: 'lnbc1'}]}),
    }),
  },
  {
    description: 'A BOLT 12 invoice with blinded paths is not supported yet',
    expected: makeExpected({
      error: [503, 'BlindedPathsNotSupported', {
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({
        responses: [{id: payment, mtokens: '100000000', paths: []}],
      }),
    }),
  },
  {
    description: 'A route into a blinded path is not supported yet',
    expected: makeExpected({
      error: [503, 'BlindedPathsNotSupported', {
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({
      route: makeRouteListener({
        routes: [[{
          channel: '0x0x1',
          path_key: '00',
          public_key: destination,
        }]],
      }),
    }),
  },
  {
    description: 'A route that does not end at the target is an error',
    expected: makeExpected({
      error: [503, 'InvalidRoute', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'ExpectedRouteToTargetDestination',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({route: makeRouteListener({routes: [other]})}),
  },
  {
    description: 'A route without hops is an error',
    expected: makeExpected({
      error: [503, 'InvalidRoute', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'ExpectedArrayOfHopsInRoute',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({route: makeRouteListener({routes: [[]]})}),
  },
  {
    description: 'The search finds the largest amount the service accepts',
    expected: makeExpected({
      asked: [
        '500000000',
        '250000000',
        '125000000',
        '187500000',
        '125000000',
        '125000000',
        '125000000',
      ],
      evaluating: 8,
      ids: [idFor(2), idFor(4), idFor(5), idFor(6)],
      paid: ['125000000', '125000000', '125000000', '125000000'],
      routes: 4,
      success: {fee_mtokens: '0', mtokens: '500000000'},
      too_high: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '500000000'}),
      invoice: makeInvoiceListener({service_max: () => '150000000'}),
    }),
  },
  {
    description: 'Invoices are asked for in whole tokens',
    expected: makeExpected({
      asked: ['300001000', '150000000', '225000000', '150000000'],
      evaluating: 4,
      ids: [idFor(1), idFor(3)],
      paid: ['150000000', '150000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '300000000'},
      too_high: 2,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '300001500'}),
      invoice: makeInvoiceListener({service_max: () => '200000000'}),
    }),
  },
  {
    description: 'The largest invoice made during a search is the one used',
    expected: makeExpected({
      asked: [
        '500000000',
        '250000000',
        '375000000',
        '437500000',
        '300000000',
      ],
      evaluating: 4,
      ids: [idFor(21), idFor(4)],
      paid: ['200000000', '300000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '500000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '500000000'}),
      invoice: makeInvoiceListener({
        responses: [
          {is_amount_too_high: true},
          {request: requestFor({id: 21, mtokens: '200000000'})},
          {request: requestFor({id: 22, mtokens: '150000000'})},
          {is_amount_too_high: true},
        ],
      }),
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'Invoices below the minimum payment are paid as they are',
    expected: makeExpected({
      asked: [
        '250000000',
        '125000000',
        '187500000',
        '125000000',
        '125000000',
        '100000000',
      ],
      evaluating: 7,
      ids: [idFor(1), idFor(3), idFor(4), idFor(5)],
      paid: ['50000000', '50000000', '50000000', '50000000'],
      routes: 4,
      success: {fee_mtokens: '0', mtokens: '200000000'},
      too_high: 2,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '250000000'}),
      invoice: makeInvoiceListener({
        invoice_max: '50000000',
        service_max: () => '150000000',
      }),
    }),
  },
  {
    description: 'A service turning down the minimum payment has no invoice',
    expected: makeExpected({
      asked: ['300000000', '150000000', '100000000'],
      error: [503, 'NoInvoiceFound', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
      too_high: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '300000000'}),
      invoice: makeInvoiceListener({service_max: () => '99999999'}),
    }),
  },
  {
    description: 'A limit that shrinks below the minimum ends the stream',
    expected: makeExpected({
      asked: [
        '500000000',
        '250000000',
        '125000000',
        '187500000',
        '125000000',
        '100000000',
      ],
      error: [503, 'NoInvoiceFound', {
        fee_mtokens: '0',
        mtokens: '125000000',
      }],
      evaluating: 4,
      ids: [idFor(2)],
      paid: ['125000000'],
      routes: 2,
      too_high: 5,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '500000000'}),
      invoice: makeInvoiceListener({
        service_max: ({paid}) => !paid ? '150000000' : '99999999',
      }),
    }),
  },
  {
    description: 'The remembered limit keeps later rounds within it',
    expected: makeExpected({
      asked: [
        '1000000000',
        '500000000',
        '250000000',
        '375000000',
        '312500000',
        '250000000',
        '250000000',
        '250000000',
      ],
      evaluating: 8,
      ids: [idFor(2), idFor(5), idFor(6), idFor(7)],
      paid: ['250000000', '250000000', '250000000', '250000000'],
      routes: 4,
      success: {fee_mtokens: '0', mtokens: '1000000000'},
      too_high: 4,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '1000000000'}),
      invoice: makeInvoiceListener({service_max: () => '300000000'}),
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'A limit that shrinks is searched for again',
    expected: makeExpected({
      asked: [
        '1000000000',
        '500000000',
        '250000000',
        '375000000',
        '312500000',
        '250000000',
        '125000000',
        '187500000',
        '125000000',
        '125000000',
        '125000000',
        '125000000',
        '125000000',
      ],
      evaluating: 14,
      ids: [
        idFor(2),
        idFor(6),
        idFor(8),
        idFor(9),
        idFor(10),
        idFor(11),
        idFor(12),
      ],
      paid: [
        '250000000',
        '125000000',
        '125000000',
        '125000000',
        '125000000',
        '125000000',
        '125000000',
      ],
      routes: 7,
      success: {fee_mtokens: '0', mtokens: '1000000000'},
      too_high: 6,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '1000000000'}),
      invoice: makeInvoiceListener({
        service_max: ({paid}) => !paid ? '300000000' : '150000000',
      }),
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'An invoice to a new destination gets a new route',
    expected: makeExpected({
      asked: ['250000000', '150000000', '100000000'],
      destinations: [otherDestination, destination, destination],
      evaluating: 5,
      ids: [idFor(1), idFor(2)],
      paid: ['150000000', '100000000'],
      routes: 3,
      success: {fee_mtokens: '0', mtokens: '250000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '250000000'}),
      invoice: makeInvoiceListener({keys: [1, 0, 0]}),
      route: makeRouteListener({routes: [other, direct]}),
    }),
  },
  {
    description: 'No route ends the stream',
    expected: makeExpected({
      asked: ['250000000', '150000000'],
      error: [503, 'NoRouteFound', {
        fee_mtokens: '0',
        mtokens: '150000000',
      }],
      evaluating: 2,
      ids: [idFor(1)],
      paid: ['150000000'],
      routes: 2,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '250000000'}),
      route: makeRouteListener({routes: [direct, null]}),
    }),
  },
  {
    description: 'A route above the fee rate needs unspent fee budget',
    expected: makeExpected({
      error: [503, 'FeeLimitReached', {fee_mtokens: '0', mtokens: '0'}],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({
      route: makeRouteListener({routes: [viaRelay('0x0x4')]}),
    }),
  },
  {
    description: 'A route above the fee rate spends budget cheaper ones left',
    expected: makeExpected({
      asked: ['400000000', '150000000', '150000000'],
      error: [503, 'FeeLimitReached', {
        fee_mtokens: '150000',
        mtokens: '300000000',
      }],
      evaluating: 5,
      ids: [idFor(1), idFor(2)],
      paid: ['150000000', '150000000'],
      routes: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({max_fee_rate: 501, mtokens: '400000000'}),
      route: makeRouteListener({
        routes: [viaRelay('0x0x3'), viaRelay('0x0x4'), viaRelay('0x0x4')],
      }),
    }),
  },
  {
    description: 'A pricier route is capped to whole tokens the budget covers',
    expected: makeExpected({
      asked: ['400000000', '100000000', '100396000'],
      error: [503, 'FeeLimitReached', {
        fee_mtokens: '100396',
        mtokens: '200396000',
      }],
      evaluating: 8,
      ids: [idFor(1), idFor(2)],
      paid: ['100000000', '100396000'],
      routes: 3,
    }),
    scenario: makeScenario({
      args: makeArgs({max_fee_rate: 501, mtokens: '400000000'}),
      route: makeRouteListener({
        routes: [
          [{channel: '0x0x12', public_key: destination}],
          viaRelay('0x0x4'),
        ],
      }),
    }),
  },
  {
    description: 'A payment whose fee fits the budget exactly is made',
    expected: makeExpected({
      asked: ['100000000', '100000000'],
      evaluating: 2,
      ids: [idFor(0), idFor(1)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '100000', mtokens: '200000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({max_shard_mtokens: '100000000', mtokens: '200000000'}),
      route: makeRouteListener({
        routes: [viaRelay('0x0x3'), viaRelay('0x0x4')],
      }),
    }),
  },
  {
    description: 'A pricier route with a base fee is capped to fit the budget',
    expected: makeExpected({
      asked: ['300000000', '150000000', '127766000'],
      evaluating: 4,
      ids: [idFor(1), idFor(2)],
      paid: ['150000000', '127766000'],
      routes: 2,
      success: {fee_mtokens: '61106', mtokens: '277766000'},
    }),
    scenario: makeScenario({
      args: makeArgs({max_fee_rate: 220, mtokens: '300000000'}),
      route: makeRouteListener({
        routes: [viaRelay('0x0x3'), viaRelay('0x0x5')],
      }),
    }),
  },
  {
    description: 'Base fees on a smaller than planned invoice are caught',
    expected: makeExpected({
      error: [503, 'FeeLimitReached', {fee_mtokens: '0', mtokens: '0'}],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({invoice_max: '50000000'}),
      route: makeRouteListener({routes: [viaRelay('0x0x5')]}),
    }),
  },
  {
    description: 'A payment hash paid before the stream is an invalid invoice',
    expected: makeExpected({
      error: [503, 'InvalidInvoice', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'ExpectedUnpaidPaymentHashInPaymentRequest',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({prior: 'SUCCEEDED'}),
  },
  {
    description: 'A payment hash being paid elsewhere is an invalid invoice',
    expected: makeExpected({
      error: [503, 'InvalidInvoice', {
        fee_mtokens: '0',
        mtokens: '0',
        reason: 'ExpectedUnpaidPaymentHashInPaymentRequest',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({prior: 'IN_FLIGHT'}),
  },
  {
    description: 'A payment hash that failed to be paid before is paid',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({prior: 'FAILED'}),
  },
  {
    description: 'An error checking for a prior payment ends the stream',
    expected: makeExpected({
      error: [503, 'GetPaymentStatusErr', {
        err: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
        fee_mtokens: '0',
        mtokens: '0',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({prior: 'error'}),
  },
  {
    description: 'A failed minimum payment is tried again at the minimum',
    expected: makeExpected({
      evaluating: 2,
      ids: [idFor(0), idFor(0)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({outcomes: ['failed']}),
  },
  {
    description: 'Payments failing three times in a row at an amount end it',
    expected: makeExpected({
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 3,
      ids: [idFor(0), idFor(0), idFor(0)],
      paid: ['100000000', '100000000', '100000000'],
      routes: 3,
    }),
    scenario: makeScenario({outcomes: ['failed', 'failed', 'failed']}),
  },
  {
    description: 'Invoices rejected three times in a row end the stream',
    expected: makeExpected({
      asked: ['100000000', '100000000', '100000000'],
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 3,
      ids: [idFor(0), idFor(1), idFor(2)],
      paid: ['100000000', '100000000', '100000000'],
      routes: 3,
    }),
    scenario: makeScenario({outcomes: ['invalid', 'invalid', 'invalid']}),
  },
  {
    description: 'Smaller invoices do not reset rejections in a row',
    expected: makeExpected({
      asked: ['100000000', '100000000', '100000000'],
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 3,
      ids: [idFor(0), idFor(1), idFor(2)],
      paid: ['100000000', '99999000', '99998000'],
      routes: 3,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({shave_mtokens: '1000'}),
      outcomes: ['invalid', 'invalid', 'invalid'],
      route: makeRouteListener({routes: [direct, direct, direct, null]}),
    }),
  },
  {
    description: 'Rejections in a row are counted across destinations',
    expected: makeExpected({
      asked: ['100000000', '100000000', '100000000'],
      destinations: [
        destination,
        destination,
        otherDestination,
        otherDestination,
        destination,
      ],
      error: [503, 'TooManyFailedPayments', {fee_mtokens: '0', mtokens: '0'}],
      evaluating: 5,
      ids: [idFor(0), idFor(1), idFor(2)],
      paid: ['100000000', '100000000', '100000000'],
      routes: 5,
    }),
    scenario: makeScenario({
      invoice: makeInvoiceListener({keys: [0, 1, 0, 1]}),
      outcomes: ['invalid', 'invalid', 'invalid'],
      route: (args, state, cbk) => {
        const hops = args.destination === destination ? direct : other;

        return cbk(null, {route: {hops}});
      },
    }),
  },
  {
    description: 'Failures in a row start over after a payment settles',
    expected: makeExpected({
      asked: [
        '300000000',
        '150000000',
        '100000000',
        '100000000',
        '100000000',
      ],
      evaluating: 8,
      ids: [
        idFor(1),
        idFor(2),
        idFor(2),
        idFor(3),
        idFor(3),
        idFor(3),
        idFor(4),
      ],
      paid: [
        '150000000',
        '100000000',
        '100000000',
        '100000000',
        '100000000',
        '100000000',
        '100000000',
      ],
      routes: 7,
      success: {fee_mtokens: '0', mtokens: '300000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '300000000'}),
      outcomes: ['failed', 'failed', 'confirmed', 'failed', 'failed'],
    }),
  },
  {
    description: 'A rejected invoice is replaced by one for the same amount',
    expected: makeExpected({
      asked: ['100000000', '100000000'],
      evaluating: 2,
      ids: [idFor(0), idFor(1)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({outcomes: ['invalid']}),
  },
  {
    description: 'A second rejection at an amount makes payments smaller',
    expected: makeExpected({
      asked: ['200000000', '200000000', '100000000', '100000000'],
      evaluating: 6,
      ids: [idFor(0), idFor(1), idFor(2), idFor(3)],
      paid: ['200000000', '200000000', '100000000', '100000000'],
      routes: 4,
      success: {fee_mtokens: '0', mtokens: '200000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '200000000'}),
      outcomes: ['invalid', 'invalid'],
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'Failed payments search for the most the destination takes',
    expected: makeExpected({
      asked: [
        '1000000000',
        '1000000000',
        '500000000',
        '500000000',
        '250000000',
        '375000000',
        '375000000',
        '312500000',
        '312500000',
        '250000000',
        '250000000',
        '250000000',
      ],
      evaluating: 24,
      ids: [
        idFor(0),
        idFor(1),
        idFor(2),
        idFor(3),
        idFor(4),
        idFor(5),
        idFor(6),
        idFor(7),
        idFor(8),
        idFor(9),
        idFor(10),
        idFor(11),
      ],
      paid: [
        '1000000000',
        '1000000000',
        '500000000',
        '500000000',
        '250000000',
        '375000000',
        '375000000',
        '312500000',
        '312500000',
        '250000000',
        '250000000',
        '250000000',
      ],
      refused: [
        '1000000000',
        '1000000000',
        '500000000',
        '500000000',
        '375000000',
        '375000000',
        '312500000',
        '312500000',
      ],
      routes: 12,
      success: {fee_mtokens: '0', mtokens: '1000000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '1000000000'}),
      fails_above: '300000000',
      route: makeRouteListener({routes: [unlimited]}),
    }),
  },
  {
    description: 'A payment in flight is waited on until it settles',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({outcomes: ['pending', 'confirmed']}),
  },
  {
    description: 'A payment that is not found is an error',
    expected: makeExpected({
      error: [503, 'PaymentNotFound', {fee_mtokens: '0', mtokens: '0'}],
    }),
    scenario: makeScenario({outcomes: ['not_found']}),
  },
  {
    description: 'A payment not found after a listener error is that error',
    expected: makeExpected({
      error: [503, 'WaitingForPaymentErr', {
        err: 'err',
        fee_mtokens: '0',
        mtokens: '0',
      }],
    }),
    scenario: makeScenario({
      outcomes: ['not_found'],
      payment: makePaymentListener({errors: ['err']}),
    }),
  },
  {
    description: 'The outcome in LND wins over a listener error',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({
      outcomes: ['confirmed'],
      payment: makePaymentListener({errors: ['err']}),
    }),
  },
  {
    description: 'An error looking up a payment ends the stream',
    expected: makeExpected({
      error: [503, 'GetPaymentOutcomeErr', {
        err: [503, 'UnexpectedGetPaymentError', {err: 'err'}],
        fee_mtokens: '0',
        id: idFor(0),
        mtokens: '0',
      }],
    }),
    scenario: makeScenario({outcomes: ['error']}),
  },
  {
    description: 'An error from the invoice listener ends the stream',
    expected: makeExpected({
      error: [503, 'WaitingForInvoiceErr', {
        err: 'err',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({invoice: ({}, state, cbk) => cbk('err')}),
  },
  {
    description: 'An error from the route listener ends the stream',
    expected: makeExpected({
      error: [503, 'WaitingForRouteErr', {
        err: 'err',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({route: ({}, state, cbk) => cbk('err')}),
  },
  {
    description: 'A missing invoice listener ends the stream',
    expected: makeExpected({
      asked: [],
      error: [503, 'ExpectedListenerForEvent', {
        event: 'waiting_for_invoice',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({unheard: ['waiting_for_invoice']}),
  },
  {
    description: 'A missing route listener ends the stream',
    expected: makeExpected({
      error: [503, 'ExpectedListenerForEvent', {
        event: 'waiting_for_route',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({unheard: ['waiting_for_route']}),
  },
  {
    description: 'A missing payment listener ends the stream',
    expected: makeExpected({
      error: [503, 'ExpectedListenerForEvent', {
        event: 'waiting_for_payment',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({unheard: ['waiting_for_payment']}),
  },
  {
    description: 'A second callback from a listener is ignored',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({
      route: (args, state, cbk) => {
        cbk(null, {route: {hops: direct}});

        return cbk('err');
      },
    }),
  },
  {
    description: 'An error with no error listener is not emitted',
    expected: makeExpected({
      evaluating: 0,
      ids: [],
      paid: [],
      routes: 0,
    }),
    scenario: makeScenario({
      invoice: ({}, state, cbk) => cbk('err'),
      unheard: ['error'],
      // Without an error listener nothing is emitted when the stream ends
      wait_for_end: () => nextImmediate().then(nextImmediate),
    }),
  },
  {
    description: 'A route that cannot carry a minimum payment is skipped',
    expected: makeExpected({
      evaluating: 2,
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({
      route: makeRouteListener({
        routes: [[{channel: '0x0x6', public_key: destination}], direct],
      }),
    }),
  },
  {
    description: 'A route that carries just over a minimum payment is used',
    expected: makeExpected({
      asked: ['300000000', '100000000', '100000000', '100000000'],
      evaluating: 6,
      ids: [idFor(1), idFor(2), idFor(3)],
      paid: ['100000000', '100000000', '100000000'],
      routes: 3,
      success: {fee_mtokens: '0', mtokens: '300000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '300000000'}),
      route: makeRouteListener({
        routes: [[{channel: '0x0x12', public_key: destination}]],
      }),
    }),
  },
  {
    description: 'A fee increase during the route search skips the route',
    expected: makeExpected({
      evaluating: 2,
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({
      route: makeRouteListener({
        routes: [[{channel: '0x0x7', public_key: destination}], direct],
      }),
    }),
  },
  {
    description: 'An error probing the route ends the stream',
    expected: makeExpected({
      error: [503, 'FindMaxPayableErr', {
        cause: 'UnexpectedErrorCode',
        fee_mtokens: '0',
        mtokens: '0',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({
      // The cause of this error is from deep in the probe, so only its code
      // is noted
      note_error: ([code, message, {err, ...details}]) => {
        const [, cause] = err;

        return [code, message, {...details, cause}];
      },
      route: makeRouteListener({
        routes: [[{channel: '0x0x9', public_key: destination}]],
      }),
    }),
  },
  {
    description: 'A route within the max timeout height is probed and paid',
    expected: makeExpected({
      success: {fee_mtokens: '0', mtokens: '100000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({max_timeout_height: bufferedTimeout}),
    }),
  },
  {
    description: 'A route over the max timeout height is not probed',
    expected: makeExpected({
      error: [503, 'ExceededMaxTimeoutHeight', {
        fee_mtokens: '0',
        mtokens: '0',
        timeout: bufferedTimeout,
      }],
      evaluating: 1,
      ids: [],
      is_probe_identified: false,
      paid: [],
    }),
    scenario: makeScenario({
      args: makeArgs({max_timeout_height: bufferedTimeout - 1}),
    }),
  },
  {
    description: 'An invoice that takes the route over the max is not paid',
    expected: makeExpected({
      asked: ['250000000', '150000000'],
      error: [503, 'ExceededMaxTimeoutHeight', {
        fee_mtokens: '0',
        mtokens: '0',
        timeout: 54,
      }],
      evaluating: 2,
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({
      args: makeArgs({
        max_timeout_height: bufferedTimeout,
        mtokens: '250000000',
      }),
      invoice: makeInvoiceListener({cltv_deltas: [undefined, 50]}),
    }),
  },
  {
    description: 'An error building the payment route ends the stream',
    expected: makeExpected({
      error: [503, 'GetRouteForPaymentErr', {
        err: [503, 'UnexpectedGetChannelsError', {err: 'err'}],
        fee_mtokens: '0',
        mtokens: '0',
      }],
      ids: [],
      paid: [],
    }),
    scenario: makeScenario({is_list_channels_failing: true}),
  },
  {
    description: 'A private channel stays known after a hint for the next one',
    expected: makeExpected({
      asked: ['100000000', '100000000'],
      evaluating: 2,
      ids: [idFor(0), idFor(1)],
      paid: ['100000000', '100000000'],
      routes: 2,
      success: {fee_mtokens: '1000', mtokens: '200000000'},
    }),
    scenario: makeScenario({
      args: makeArgs({max_shard_mtokens: '100000000', mtokens: '200000000'}),
      invoice: makeInvoiceListener({
        routes: ({index}) => !index ? privateHints : updatedHints,
      }),
      route: makeRouteListener({routes: [viaPrivate]}),
    }),
  },
  {
    description: 'Route hints give the policy of a private channel',
    expected: makeExpected({
      asked: ['250000000', '125000000', '187500000', '125000000'],
      evaluating: 4,
      ids: [idFor(1), idFor(3)],
      paid: ['125000000', '125000000'],
      routes: 2,
      success: {fee_mtokens: '0', mtokens: '250000000'},
      too_high: 2,
    }),
    scenario: makeScenario({
      args: makeArgs({mtokens: '250000000'}),
      invoice: makeInvoiceListener({
        routes: ({index}) => hintsFor(index < 3 ? '0x0x8' : '0x0x13'),
        service_max: () => '150000000',
      }),
      route: makeRouteListener({routes: [hinted]}),
    }),
  },
];

tests.forEach(({args, description, error, expected, scenario}) => {
  return test(description, async t => {
    if (!!error) {
      throws(() => subscribeToStreamingPay(args), error, 'Got error');
    } else {
      const observed = await observeStream({scenario, timers: t.mock.timers});

      strictSame(observed, expected, 'Got expected stream');
    }

    return;
  });
});
