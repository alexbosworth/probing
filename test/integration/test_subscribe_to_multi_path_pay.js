const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const asyncRetry = require('async/retry');
const {createInvoice} = require('ln-service');
const {getChannel} = require('ln-service');
const {getInvoice} = require('ln-service');
const {getPayment} = require('ln-service');
const {parsePaymentRequest} = require('ln-service');
const {setupChannel} = require('ln-docker-daemons');
const {spawnLightningCluster} = require('ln-docker-daemons');
const {updateRoutingFees} = require('ln-service');

const {subscribeToMultiPathPay} = require('./../../');
const {subscribeToMultiPathProbe} = require('./../../');

const baseFeeMtokens = '1000';
const capacity = 1e6;
const delay = 100;
const feeRate = 100;
const interval = 100;
const maxFee = 1000;
const size = 4;
const sumOf = arr => arr.reduce((sum, n) => sum + BigInt(n), BigInt(Number()));
const times = 1000;
const tokens = 12e5;

// Wait for a multiple path payment to end, noting what it announced as paid
const waitForPay = args => new Promise(resolve => {
  const paid = [];
  const sub = subscribeToMultiPathPay(args);

  sub.on('paid', ({secret}) => paid.push(secret));

  sub.once('error', error => resolve({error, paid}));
  sub.once('failure', () => resolve({paid, is_failure: true}));
  sub.once('success', ({routes}) => resolve({paid, routes}));

  return;
});

// Paying over multiple paths should pay more than a single path can carry
test('Subscribe to multi path pay', async () => {
  const {kill, nodes} = await spawnLightningCluster({size});

  const [{generate, lnd}, first, second, target] = nodes;

  const relays = [first, second];

  try {
    // Open a channel out to each relay
    const outs = [
      await setupChannel({capacity, generate, lnd, to: first}),
      await setupChannel({capacity, generate, lnd, to: second}),
    ];

    // Open a channel from each relay to the destination
    const ins = [
      await setupChannel({
        capacity,
        generate: first.generate,
        lnd: first.lnd,
        to: target,
      }),
      await setupChannel({
        capacity,
        generate: second.generate,
        lnd: second.lnd,
        to: target,
      }),
    ];

    // The relays charge a fee so that paying over them has a cost
    await Promise.all(relays.map(relay => {
      return updateRoutingFees({
        base_fee_mtokens: baseFeeMtokens,
        fee_rate: feeRate,
        lnd: relay.lnd,
      });
    }));

    // Wait for the policies of the channels to be known, with the relay fees
    await asyncRetry({interval, times}, async () => {
      const known = await Promise.all(outs.concat(ins).map(({id}) => {
        return getChannel({id, lnd});
      }));

      known.forEach(({policies}) => {
        if (!!policies.find(n => n.cltv_delta === undefined)) {
          throw new Error('ExpectedBothChannelPolicies');
        }
      });

      // The channels into the destination follow the channels out
      known.slice(outs.length).forEach(({policies}, i) => {
        const policy = policies.find(n => n.public_key === relays[i].id);

        if (policy.fee_rate !== feeRate) {
          throw new Error('ExpectedRelayFeeRateInChannelPolicy');
        }
      });

      return;
    });

    const invoice = await createInvoice({tokens, lnd: target.lnd});

    const request = parsePaymentRequest({request: invoice.request});

    // Probe to find the paths, which together can carry the payment
    const {paths} = await new Promise((resolve, reject) => {
      const sub = subscribeToMultiPathProbe({
        lnd,
        cltv_delta: request.cltv_delta,
        destination: request.destination,
        evaluation_delay_ms: delay,
        features: request.features,
        max_paths: relays.length,
      });

      sub.once('error', reject);
      sub.once('failure', () => reject(new Error('ExpectedPathsFromProbe')));
      sub.once('success', resolve);

      return;
    });

    strictSame(paths.length, relays.length, 'Found a path over each relay');

    paths.forEach(path => {
      return strictSame(path.liquidity < tokens, true, 'No path has it all');
    });

    const args = {
      lnd,
      paths,
      cltv_delta: request.cltv_delta,
      destination: request.destination,
      id: request.id,
      max_fee: maxFee,
      mtokens: request.mtokens,
      payment: request.payment,
    };

    // A max fee that the paths together go over means nothing is sent
    const limited = await waitForPay({...args, max_fee: Number()});

    const [, limitedMessage] = limited.error;

    strictSame(limitedMessage, 'ExceededMaxFeeLimit', 'Fee limit is hit');
    strictSame(limited.paid, [], 'Fee limited payment is not paid');

    await rejects(
      getPayment({lnd, id: request.id}),
      [404, 'SentPaymentNotFound'],
      'Nothing was sent for the fee limited payment'
    );

    // The payment is made across both of the paths
    const paid = await waitForPay(args);

    strictSame(paid.error, undefined, 'Payment has no error');
    strictSame(paid.paid, [invoice.secret], 'Payment is announced as paid');
    strictSame(paid.routes.length, relays.length, 'Paid over both paths');

    const fees = sumOf(paid.routes.map(n => n.fee_mtokens));

    strictSame(fees > BigInt(Number()), true, 'The relays were paid fees');

    const isWithinFee = fees <= BigInt(maxFee) * BigInt(1e3);

    strictSame(isWithinFee, true, 'Fees are within the max fee');

    // The destination can still be settling after the payment is seen as paid
    const received = await asyncRetry({interval, times}, async () => {
      const got = await getInvoice({id: request.id, lnd: target.lnd});

      if (!!got.is_confirming) {
        throw new Error('ExpectedDestinationFinishedSettling');
      }

      return got;
    });

    strictSame(received.is_confirmed, true, 'Destination was paid');
    strictSame(received.received_mtokens, request.mtokens, 'Got the total');

    // Paying a hash that is already paid finds the payment that settled
    const again = await waitForPay(args);

    strictSame(again.error, undefined, 'Paying again has no error');
    strictSame(again.paid, [invoice.secret], 'Paying again finds the payment');
    strictSame(again.routes.length, relays.length, 'Found both paid paths');

    const delivered = again.routes.map(route => {
      return BigInt(route.mtokens) - BigInt(route.fee_mtokens);
    });

    const total = sumOf(delivered).toString();

    strictSame(total, request.mtokens, 'Paid paths deliver the total');
  } finally {
    await kill({});
  }
});
