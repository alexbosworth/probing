const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const asyncRetry = require('async/retry');
const {createInvoice} = require('ln-service');
const {getChannel} = require('ln-service');
const {getInvoices} = require('ln-service');
const {payViaRoutes} = require('ln-service');
const {probeForRoute} = require('ln-service');
const {setupChannel} = require('ln-docker-daemons');
const {spawnLightningCluster} = require('ln-docker-daemons');

const {subscribeToStreamingPay} = require('./../../');

const capacity = 1e6;
const delay = 100;
const interval = 100;
const lowHeight = 1;
const maxFeeRate = 1000;
const minShardMtokens = '100000000';
const mtokens = '1200000000';
const sumOf = arr => arr.reduce((sum, n) => sum + BigInt(n), BigInt(Number()));
const times = 1000;

// Streaming a payment should pay more than a single route can carry
test('Subscribe to streaming pay', async () => {
  const {kill, nodes} = await spawnLightningCluster({size: 2});

  const [{generate, lnd}, target] = nodes;

  try {
    // Open two channels to the destination so no single route has the total
    const channels = [
      await setupChannel({capacity, generate, lnd, to: target}),
      await setupChannel({capacity, generate, lnd, to: target}),
    ];

    // Wait for both policies of both channels to be known
    await asyncRetry({interval, times}, async () => {
      const found = await Promise.all(channels.map(({id}) => {
        return getChannel({id, lnd});
      }));

      found.forEach(({policies}) => {
        if (!!policies.find(n => n.cltv_delta === undefined)) {
          throw new Error('ExpectedBothChannelPolicies');
        }
      });

      return;
    });

    // A stream stops before it probes a route that is over the max height
    const capped = await new Promise(resolve => {
      const attempted = [];

      const sub = subscribeToStreamingPay({
        lnd,
        mtokens,
        evaluation_delay_ms: delay,
        max_fee_rate: maxFeeRate,
        max_timeout_height: lowHeight,
        min_shard_mtokens: minShardMtokens,
      });

      sub.on('waiting_for_invoice', ({mtokens}, cbk) => {
        return createInvoice({mtokens, lnd: target.lnd}, cbk);
      });

      // The route is found without the max height, so the stream checks it
      sub.on('waiting_for_route', (args, cbk) => {
        return probeForRoute({
          ...args,
          lnd,
          max_timeout_height: undefined,
        },
        cbk);
      });

      sub.on('waiting_for_payment', ({id}, cbk) => {
        attempted.push(id);

        return cbk([503, 'UnexpectedPaymentOverMaxTimeoutHeight']);
      });

      sub.once('error', error => resolve({attempted, error}));
      sub.once('success', () => resolve({attempted}));

      return;
    });

    const [, cappedMessage, cappedDetails] = capped.error;

    strictSame(cappedMessage, 'ExceededMaxTimeoutHeight', 'Height is capped');
    strictSame(cappedDetails.mtokens, '0', 'Nothing paid over the max height');
    strictSame(capped.attempted, [], 'No payment over the max height');

    const announced = [];
    const payments = [];

    const sub = subscribeToStreamingPay({
      lnd,
      mtokens,
      evaluation_delay_ms: delay,
      max_fee_rate: maxFeeRate,
      min_shard_mtokens: minShardMtokens,
    });

    // The destination makes an invoice for every requested amount
    sub.on('waiting_for_invoice', ({mtokens}, cbk) => {
      return createInvoice({mtokens, lnd: target.lnd}, cbk);
    });

    // Routes are found by probing for them
    sub.on('waiting_for_route', (args, cbk) => {
      return probeForRoute({...args, lnd}, cbk);
    });

    // Payments that settled are announced
    sub.on('paid', ({mtokens}) => announced.push(mtokens));

    // Payments are made over the routes that were built
    sub.on('waiting_for_payment', ({id, route}, cbk) => {
      payments.push(route);

      return payViaRoutes({id, lnd, routes: [route]}, cbk);
    });

    const paid = await new Promise((resolve, reject) => {
      sub.once('error', reject);
      sub.once('success', resolve);
    });

    strictSame(payments.length > [paid].length, true, 'Paid several times');

    strictSame(sumOf(announced).toString(), paid.mtokens, 'Paid is announced');

    // Every payment is smaller than the total that was paid
    payments.forEach(route => {
      const isShard = BigInt(route.mtokens) < BigInt(mtokens);

      return strictSame(isShard, true, 'Payment is a part of the total');
    });

    const remainder = BigInt(mtokens) - BigInt(paid.mtokens);

    strictSame(remainder < BigInt(minShardMtokens), true, 'Paid nearly all');

    // The destination can still be settling after the payments are paid
    const {invoices} = await asyncRetry({interval, times}, async () => {
      const got = await getInvoices({lnd: target.lnd});

      if (!!got.invoices.find(n => !!n.is_confirming)) {
        throw new Error('ExpectedDestinationFinishedSettling');
      }

      return got;
    });

    // The destination received everything that was paid
    const settled = invoices.filter(n => !!n.is_confirmed);

    const received = sumOf(settled.map(n => n.received_mtokens)).toString();

    strictSame(received, paid.mtokens, 'Destination received the payments');
  } finally {
    await kill({});
  }
});
