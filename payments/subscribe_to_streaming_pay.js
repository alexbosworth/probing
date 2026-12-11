const EventEmitter = require('events');

const asyncAuto = require('async/auto');
const asyncReflect = require('async/reflect');
const asyncWhilst = require('async/whilst');

const checkStreamingPayArgs = require('./check_streaming_pay_args');
const feeBudgetForStreamingPay = require('./fee_budget_for_streaming_pay');
const getPaymentOutcome = require('./get_payment_outcome');
const getPaymentStatus = require('./get_payment_status');
const getRouteForPayment = require('./get_route_for_payment');
const getRouteMax = require('./get_route_max');
const getStreamingInvoice = require('./get_streaming_invoice');
const hopsForRoute = require('./hops_for_route');
const isInvoiceExpiring = require('./is_invoice_expiring');
const isInvoiceForRoute = require('./is_invoice_for_route');
const isInvoiceForTarget = require('./is_invoice_for_target');
const isWithinFeeBudget = require('./is_within_fee_budget');
const maxMtokensAfterFailures = require('./max_mtokens_after_failures');
const maxMtokensForRouteFee = require('./max_mtokens_for_route_fee');
const mergeRouteHints = require('./merge_route_hints');

const blindedPathsError = 'BlindedPathsNotSupported';
const cltvDeltaBuffer = 3;
const largest = (a, b) => a === undefined || b > a ? b : a;
const maxFailuresInARow = 3;
const {nextTick} = process;
const paidHashError = 'ExpectedUnpaidPaymentHashInPaymentRequest';
const smaller = (a, b) => a < b ? a : b;

/** Subscribe to stream a payment as a series of payments

  Each payment is sized to the most that a single route can carry, and the
  caller answers these events to make the payments:

  `waiting_for_invoice`: Ask the destination for an invoice for `mtokens` and
  call back with the payment request. Call back with `is_amount_too_high` when
  the destination turns the amount down, and smaller amounts will be tried.

  `waiting_for_route`: Find a route to the destination, for example with
  `probeForRoute`, and call back with it. Call back without a route to end the
  stream.

  `waiting_for_payment`: Pay the route through the same `lnd`, for example with
  `payViaRoutes`, and call back once the attempt is over, whether it settled or
  failed. The outcome of the payment is looked up in `lnd`, and a payment that
  settled is emitted as `paid`. A callback error only ends the stream when
  `lnd` has no record of the payment.

  A failed payment makes later payments smaller. A first rejection by the
  destination gets a new invoice for the same amount instead, but every
  rejection counts as a failed payment. The stream ends when there is no route,
  when the invoice or route callback has an error, when the fee budget runs
  out, when a route goes over the max timeout height, or when payments fail or
  invoices expire three times in a row at the same amount. Errors carry the
  totals paid so far. The stream succeeds once less than a minimum payment,
  100,000 sats by default, is left to pay.

  A route that can't carry a minimum payment, or where a fee went up during
  the search, is skipped and another route is asked for. There is no limit on
  how many routes are skipped, so keep a deadline in the `waiting_for_route`
  listener and call back without a route once it passes.

  {
    [evaluation_delay_ms]: <Evaluation Delay Milliseconds Number>
    lnd: <Authenticated LND API Object>
    max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
    [max_shard_mtokens]: <Maximum Single Payment Millitokens String>
    [max_timeout_height]: <Maximum CLTV Timeout Height Number>
    [min_shard_mtokens]: <Smallest Invoice To Ask For Millitokens String>
    mtokens: <Maximum Total Millitokens To Pay String>
  }

  @throws
  <Error Array>

  @returns
  <EventEmitter Object>

  @event 'error'
  <Error Array>

  @event 'evaluating'
  {
    tokens: <Tokens Number>
  }

  @event 'paid'
  {
    fee_mtokens: <Fee Paid Millitokens String>
    id: <Payment Hash Hex String>
    mtokens: <Delivered Millitokens String>
    secret: <Payment Preimage Hex String>
  }

  @event 'success'
  {
    fee_mtokens: <Total Fees Paid Millitokens String>
    mtokens: <Total Paid Millitokens String>
  }

  @event 'waiting_for_invoice' (args, cbk)
  {
    mtokens: <Invoice Amount Millitokens String>
  }

  cbk(err, {
    [is_amount_too_high]: <Service Turned Down Amount Bool>
    [request]: <BOLT 11 Payment Request String>
  })

  @event 'waiting_for_payment' (args, cbk)
  {
    id: <Payment Hash Hex String>
    route: {
      fee: <Total Fee Tokens To Pay Number>
      fee_mtokens: <Total Fee Millitokens To Pay String>
      hops: [{
        channel: <Standard Format Channel Id String>
        fee: <Fee Number>
        fee_mtokens: <Fee Millitokens String>
        forward: <Forward Tokens Number>
        forward_mtokens: <Forward Millitokens String>
        public_key: <Public Key Hex String>
        timeout: <Timeout Block Height Number>
      }]
      mtokens: <Total Millitokens To Pay String>
      [payment]: <Payment Identifier Hex String>
      timeout: <Expiration Block Height Number>
      tokens: <Total Tokens To Pay Number>
      [total_mtokens]: <Total Millitokens String>
    }
  }

  cbk(err)

  @event 'waiting_for_route' (args, cbk)
  {
    cltv_delta: <Final CLTV Delta Number>
    destination: <Destination Public Key Hex String>
    features: [{
      bit: <Feature Bit Number>
    }]
    max_fee_mtokens: <Maximum Fee For Minimum Payment Millitokens String>
    [max_timeout_height]: <Maximum CLTV Timeout Height Number>
    mtokens: <Minimum Payment Millitokens String>
    payment: <Payment Identifier Hex String>
    [routes]: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
    total_mtokens: <Minimum Payment Millitokens String>
  }

  cbk(err, {
    [route]: {
      hops: [{
        channel: <Standard Format Channel Id String>
        public_key: <Public Key Hex String>
      }]
    }
  })
*/
module.exports = args => {
  const min = BigInt(checkStreamingPayArgs(args).min_mtokens);

  const emitter = new EventEmitter();
  let failed;
  let failedInARow = Number();
  let fees = BigInt(Number());
  let hints = [];
  let lastFailure;
  let limit;
  const maxShard = args.max_shard_mtokens;
  let paid = BigInt(Number());
  const paidIds = [];
  let rejection;
  let settled;
  let target;
  const total = BigInt(args.mtokens);
  let unpaid;

  // What is left to pay
  const remaining = () => total - paid;

  // Search between amounts that settled and failed when a payment failed
  const search = () => maxMtokensAfterFailures({
    failed: failed === undefined ? undefined : failed.toString(),
    min_mtokens: min.toString(),
    settled: settled === undefined ? undefined : settled.toString(),
  });

  // The most to pay in a single payment is what is left, within the limits
  const most = () => {
    const left = !!limit ? smaller(limit, remaining()) : remaining();
    const searching = search().mtokens;

    const capped = !maxShard ? left : smaller(BigInt(maxShard), left);

    return !searching ? capped : smaller(BigInt(searching), capped);
  };

  // Totals paid so far
  const totals = () => ({
    fee_mtokens: fees.toString(),
    mtokens: paid.toString(),
  });

  // Ask listeners for something and take only their first callback
  const waitFor = (event, data, cbk) => {
    let isCalled = false;

    // Exit early when there is no listener to answer the event
    if (!emitter.listenerCount(event)) {
      return cbk([503, 'ExpectedListenerForEvent', {event}]);
    }

    emitter.emit(event, data, (err, res) => {
      // Exit early when the callback was already called
      if (!!isCalled) {
        return;
      }

      isCalled = true;

      // The listener answer is passed along, including its error
      return cbk(null, {res, err: err || undefined});
    });

    return;
  };

  // Wait for the invoice listener to give an invoice for an amount
  const waitForInvoice = ({mtokens}, cbk) => {
    return waitFor('waiting_for_invoice', {mtokens}, cbk);
  };

  // Take a new invoice as the target of the stream, with any limit found
  const takeInvoice = res => {
    const {invoice} = res;

    // Hints, limits and searches only apply to the current destination, but
    // failures in a row are counted across destinations
    if (!!target && target.destination !== invoice.destination) {
      failed = undefined;
      hints = [];
      limit = undefined;
      rejection = undefined;
      settled = undefined;
    }

    // Route hints are collected across invoices to know private channels
    hints = mergeRouteHints({hints, routes: invoice.routes || []}).hints;

    // Remember the limit of the destination when it turned down an amount
    if (res.limit !== undefined) {
      limit = BigInt(res.limit);
    }

    // Blocks are added to the final CLTV delta in case one arrives in between
    target = {
      cltv_delta: invoice.cltv_delta + cltvDeltaBuffer,
      destination: invoice.destination,
      features: invoice.features,
      payment: invoice.payment,
      routes: invoice.routes,
    };

    unpaid = invoice;

    return;
  };

  // Count a failure in a row by the amount that the round planned to pay
  const countFailure = ({planned}) => {
    // Failures planned at the same amount or more are failing in a row
    const isInARow = lastFailure !== undefined && planned >= lastFailure;

    failedInARow = isInARow ? failedInARow + 1 : 1;
    lastFailure = planned;

    return;
  };

  // Account for a payment that failed
  const takeFailure = ({attempted, failure, planned}) => {
    countFailure({planned});

    // Exit early when the payment failed before the destination
    if (!failure.is_invalid_payment) {
      // A failed payment proves the route search wrong at its amount
      failed = attempted;

      return;
    }

    // A destination that rejected the invoice is asked for another
    unpaid = undefined;

    const isFirstRejection = !rejection || planned < rejection.planned;

    // Exit early on a first rejection, which may be about the invoice
    if (isFirstRejection) {
      rejection = {attempted, planned};

      return;
    }

    // Rejected again, so search below the smallest amount turned down
    failed = smaller(attempted, rejection.attempted);
    rejection = undefined;

    return;
  };

  // Make a single payment of the stream
  const payRound = cbk => {
    const routeTarget = target;

    return asyncAuto({
      // Fee budget for this round
      budget: cbk => {
        return cbk(null, feeBudgetForStreamingPay({
          fees: fees.toString(),
          max_fee_rate: args.max_fee_rate,
          min_mtokens: min.toString(),
          paid: paid.toString(),
        }));
      },

      // The most to pay in this round
      max: cbk => cbk(null, most().toString()),

      // Ask for a route to the target, with a minimum payment as the probe
      getRoute: ['budget', ({budget}, cbk) => {
        return waitFor('waiting_for_route', {
          cltv_delta: routeTarget.cltv_delta,
          destination: routeTarget.destination,
          features: routeTarget.features,
          max_fee_mtokens: budget.max_fee_mtokens,
          max_timeout_height: args.max_timeout_height,
          mtokens: min.toString(),
          payment: routeTarget.payment,
          routes: routeTarget.routes,
          total_mtokens: min.toString(),
        },
        cbk);
      }],

      // Check the route that was found
      hops: ['getRoute', ({getRoute}, cbk) => {
        if (!!getRoute.err) {
          return cbk([503, 'WaitingForRouteErr', {err: getRoute.err}]);
        }

        // Exit early when there are no more routes
        if (!getRoute.res || !getRoute.res.route) {
          return cbk([503, 'NoRouteFound']);
        }

        const checked = (() => {
          try {
            return hopsForRoute({route: getRoute.res.route});
          } catch (err) {
            return {err};
          }
        })();

        // Exit early when the route goes into a blinded path
        if (!!checked.err && checked.err.message === blindedPathsError) {
          return cbk([503, blindedPathsError]);
        }

        // Exit early when the route can't be used
        if (!!checked.err) {
          return cbk([503, 'InvalidRoute', {reason: checked.err.message}]);
        }

        const [finalHop] = checked.hops.slice().reverse();

        // Exit early when the route doesn't end at the target
        if (finalHop.public_key !== routeTarget.destination) {
          const reason = 'ExpectedRouteToTargetDestination';

          return cbk([503, 'InvalidRoute', {reason}]);
        }

        return cbk(null, checked.hops);
      }],

      // Find the most the route can carry
      getMax: ['hops', 'max', ({hops, max}, cbk) => {
        return getRouteMax({
          emitter,
          hops,
          cltv_delta: routeTarget.cltv_delta,
          delay: args.evaluation_delay_ms,
          lnd: args.lnd,
          max_mtokens: max,
          max_timeout_height: args.max_timeout_height,
          min_mtokens: min.toString(),
          payment: routeTarget.payment,
          routes: !!hints.length ? hints : undefined,
        },
        cbk);
      }],

      // Cap the amount by the fee budget
      amount: ['getMax', 'hops', 'max', ({getMax, hops, max}, cbk) => {
        // Exit early when not even a minimum payment fits on the route
        if (!getMax.mtokens) {
          return cbk(null, {});
        }

        // The route fee is measured at the minimum and at the most it carries
        const capped = maxMtokensForRouteFee({
          fee_mtokens: getMax.fee_mtokens,
          fees: fees.toString(),
          hops_count: hops.length,
          max_fee_rate: args.max_fee_rate,
          min_fee_mtokens: getMax.min_fee_mtokens,
          min_mtokens: min.toString(),
          mtokens: getMax.mtokens,
          paid: paid.toString(),
        });

        // Never pay more than what is left or what the destination allows
        const mtokens = smaller(BigInt(capped.mtokens), BigInt(max));

        // Exit with error when the budget can't cover a minimum payment
        if (mtokens < min) {
          return cbk([503, 'FeeLimitReached']);
        }

        return cbk(null, {mtokens: mtokens.toString()});
      }],

      // Get an invoice for the amount, unless the unpaid one can be paid
      getInvoice: ['amount', 'hops', ({amount, hops}, cbk) => {
        // Exit early when there is no amount to pay on this route
        if (!amount.mtokens) {
          return cbk(null, {});
        }

        const reuse = isInvoiceForRoute({
          hops,
          invoice: unpaid,
          mtokens: amount.mtokens,
          now: new Date().toISOString(),
        });

        // An unpaid invoice that expired before it was paid counts in a row
        if (!!reuse.is_expired) {
          countFailure({planned: BigInt(amount.mtokens)});
        }

        // Exit early when the unpaid invoice can be paid on this route
        if (!!reuse.is_for_route) {
          return cbk(null, {invoice: unpaid, is_reused: true});
        }

        return getStreamingInvoice({
          waitForInvoice,
          min_mtokens: min.toString(),
          mtokens: amount.mtokens,
          paid: paidIds,
        },
        cbk);
      }],

      // Take a new invoice and check that it goes where the route goes
      payable: ['getInvoice', ({getInvoice}, cbk) => {
        // Exit early when there is no invoice
        if (!getInvoice.invoice) {
          return cbk(null, {});
        }

        // Exit early when the unpaid invoice is paid again
        if (!!getInvoice.is_reused) {
          return cbk(null, {invoice: getInvoice.invoice});
        }

        takeInvoice(getInvoice);

        const isForTarget = isInvoiceForTarget({
          invoice: getInvoice.invoice,
          target: routeTarget,
        });

        // Exit early when the invoice points somewhere the route doesn't go
        if (!isForTarget.is_for_target) {
          return cbk(null, {});
        }

        return cbk(null, {invoice: getInvoice.invoice});
      }],

      // Build the route to pay the invoice
      getPaymentRoute: ['hops', 'payable', ({hops, payable}, cbk) => {
        // Exit early when there is no invoice to pay on this route
        if (!payable.invoice) {
          return cbk(null, {});
        }

        return asyncReflect(getRouteForPayment)({
          cltv_delta: payable.invoice.cltv_delta + cltvDeltaBuffer,
          destination: payable.invoice.destination,
          lnd: args.lnd,
          mtokens: payable.invoice.mtokens,
          path: {
            channels: hops.map(n => n.channel),
            relays: hops.map(n => n.public_key),
          },
          payment: payable.invoice.payment,
          routes: !!hints.length ? hints : undefined,
          total_mtokens: payable.invoice.mtokens,
        },
        cbk);
      }],

      // Check the route to pay against the fee budget
      paymentRoute: [
        'getPaymentRoute',
        'payable',
        ({getPaymentRoute, payable}, cbk) =>
      {
        // Exit early when there is no invoice to pay on this route
        if (!payable.invoice) {
          return cbk(null, {});
        }

        if (!!getPaymentRoute.error) {
          const err = getPaymentRoute.error;

          return cbk([503, 'GetRouteForPaymentErr', {err}]);
        }

        const {route} = getPaymentRoute.value;

        const maxHeight = args.max_timeout_height;

        // Exit with error when the route would lock funds for too long
        if (!!maxHeight && route.timeout > maxHeight) {
          const {timeout} = route;

          return cbk([503, 'ExceededMaxTimeoutHeight', {timeout}]);
        }

        const budget = isWithinFeeBudget({
          fee_mtokens: route.fee_mtokens,
          fees: fees.toString(),
          max_fee_rate: args.max_fee_rate,
          mtokens: payable.invoice.mtokens,
          paid: paid.toString(),
        });

        // Exit with error when the exact route would exceed the fee budget
        if (!budget.is_within_budget) {
          return cbk([503, 'FeeLimitReached']);
        }

        return cbk(null, {route});
      }],

      // Look for a payment to the payment hash from outside of the stream
      getPriorPayment: [
        'payable',
        'paymentRoute',
        ({payable, paymentRoute}, cbk) =>
      {
        // Exit early when there is no route to pay
        if (!paymentRoute.route) {
          return cbk(null, {});
        }

        const {id} = payable.invoice;

        return asyncReflect(getPaymentStatus)({id, lnd: args.lnd}, cbk);
      }],

      // Make sure the payment hash was not paid outside of the stream
      checkHash: ['getPriorPayment', ({getPriorPayment}, cbk) => {
        if (!!getPriorPayment.error) {
          const err = getPriorPayment.error;

          return cbk([503, 'GetPaymentStatusErr', {err}]);
        }

        const prior = getPriorPayment.value || {};

        // Exit with error when the hash was already paid or is being paid
        if (!!prior.is_confirmed || !!prior.is_pending) {
          return cbk([503, 'InvalidInvoice', {reason: paidHashError}]);
        }

        return cbk();
      }],

      // Drop an invoice that would expire before it could be paid
      checkExpiry: [
        'amount',
        'checkHash',
        'payable',
        'paymentRoute',
        ({amount, payable, paymentRoute}, cbk) =>
      {
        // Exit early when there is no route to pay
        if (!paymentRoute.route) {
          return cbk(null, {});
        }

        const expiry = isInvoiceExpiring({
          expires_at: payable.invoice.expires_at,
          now: new Date().toISOString(),
        });

        // Exit early without paying when the invoice expires too soon
        if (!!expiry.is_expiring) {
          // An expired invoice counts in a row but says nothing of the amount
          countFailure({planned: BigInt(amount.mtokens)});

          unpaid = undefined;

          return cbk(null, {});
        }

        return cbk(null, {route: paymentRoute.route});
      }],

      // Ask for the payment to be made
      pay: ['checkExpiry', 'payable', ({checkExpiry, payable}, cbk) => {
        // Exit early when there is no route to pay
        if (!checkExpiry.route) {
          return cbk(null, {});
        }

        return waitFor('waiting_for_payment', {
          id: payable.invoice.id,
          route: checkExpiry.route,
        },
        cbk);
      }],

      // Look up the outcome of the payment in LND
      getOutcome: [
        'checkExpiry',
        'pay',
        'payable',
        ({checkExpiry, payable}, cbk) =>
      {
        // Exit early when no payment was attempted
        if (!checkExpiry.route) {
          return cbk(null, {});
        }

        const {id} = payable.invoice;

        return asyncReflect(getPaymentOutcome)({id, lnd: args.lnd}, cbk);
      }],

      // Account for the outcome of the payment
      outcome: [
        'amount',
        'getOutcome',
        'pay',
        'payable',
        ({amount, getOutcome, pay, payable}, cbk) =>
      {
        // Exit with error when the outcome of the payment is unknown
        if (!!getOutcome.error) {
          const err = getOutcome.error;
          const {id} = payable.invoice;

          return cbk([503, 'GetPaymentOutcomeErr', {err, id}]);
        }

        // Exit early when no payment was attempted
        if (!getOutcome.value) {
          return cbk();
        }

        const outcome = getOutcome.value;

        // Exit with the listener error when LND has no record of the payment
        if (!outcome.is_found && !!pay.err) {
          return cbk([503, 'WaitingForPaymentErr', {err: pay.err}]);
        }

        // Exit with error when LND has no record of the payment
        if (!outcome.is_found) {
          return cbk([503, 'PaymentNotFound']);
        }

        const attempted = BigInt(payable.invoice.mtokens);
        const planned = BigInt(amount.mtokens);

        // Exit early when the payment failed
        if (!!outcome.failed) {
          takeFailure({attempted, planned, failure: outcome.failed});

          return cbk();
        }

        const fee = BigInt(outcome.payment.fee_mtokens);

        const delivered = BigInt(outcome.payment.mtokens) - fee;

        // The payment settled, count what LND reports
        failedInARow = Number();
        fees += fee;
        lastFailure = undefined;
        paid += delivered;
        paidIds.push(payable.invoice.id);
        rejection = undefined;
        settled = largest(settled, delivered);
        unpaid = undefined;

        emitter.emit('paid', {
          fee_mtokens: fee.toString(),
          id: payable.invoice.id,
          mtokens: delivered.toString(),
          secret: outcome.payment.secret,
        });

        return cbk();
      }],

      // Stop when payments fail or invoices expire too many times in a row
      checkFailures: ['outcome', ({}, cbk) => {
        // Exit with error when payments keep failing at the same amount
        if (failedInARow >= maxFailuresInARow) {
          return cbk([503, 'TooManyFailedPayments']);
        }

        return cbk();
      }],
    },
    cbk);
  };

  asyncAuto({
    // Wait for listeners to attach
    init: cbk => nextTick(cbk),

    // Get an invoice for the most to pay to find the destination and any limit
    getFirstInvoice: ['init', ({}, cbk) => {
      return getStreamingInvoice({
        waitForInvoice,
        min_mtokens: min.toString(),
        mtokens: most().toString(),
        paid: paidIds,
      },
      cbk);
    }],

    // The first invoice is the first target of the stream
    takeFirstInvoice: ['getFirstInvoice', ({getFirstInvoice}, cbk) => {
      takeInvoice(getFirstInvoice);

      return cbk();
    }],

    // Pay in rounds until less than a minimum payment is left
    pay: ['takeFirstInvoice', ({}, cbk) => {
      return asyncWhilst(cbk => cbk(null, remaining() >= min), payRound, cbk);
    }],
  },
  err => {
    // Exit early when there is an error but no error listener
    if (!!err && !emitter.listenerCount('error')) {
      return;
    }

    // An error ending the stream carries the totals paid so far
    if (!!err) {
      const [code, message, details] = err;

      return emitter.emit('error', [code, message, {...details, ...totals()}]);
    }

    return emitter.emit('success', totals());
  });

  return emitter;
};
