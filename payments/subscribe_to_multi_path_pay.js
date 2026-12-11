const EventEmitter = require('events');

const asyncAuto = require('async/auto');
const asyncMap = require('async/map');
const asyncReflect = require('async/reflect');
const asyncRetry = require('async/retry');
const asyncWhilst = require('async/whilst');
const {subscribeToPayViaRoutes} = require('ln-service');

const getRouteForPayment = require('./get_route_for_payment');
const getSentPaymentOutcome = require('./get_sent_payment_outcome');
const mtokensForMultiPathPayment = require('./mtokens_for_multi_path_payment');
const sortMultiplePaymentPaths = require('./sort_multiple_payment_paths');

const defaultCltvDelta = 144;
const {isArray} = Array;
const isMppTimeout = n => n.reason === 'MppTimeout';
const isRejected = n => n.reason === 'UnknownPaymentHash';
const maxAttempts = 10;
const millitokensAsTokens = n => Number(BigInt(n) / BigInt(1e3));
const {nextTick} = process;
const sumTokens = arr => arr.reduce((sum, n) => sum + n, Number());
const tokensAsMillitokens = tokens => BigInt(tokens) * BigInt(1e3);
const unknownOutcomeError = 'UnknownOutcomeOfMultiPathPayment';

/** Subscribe to a payment over multiple paths

  {
    [cltv_delta]: <Final CLTV Delta Number>
    destination: <Destination Public Key Hex String>
    id: <Payment Hash Hex String>
    lnd: <Authenticated LND API Object>
    [lookup_timeout_ms]: <Wait For Payment Status Milliseconds Number>
    [max_attempts]: <Maximum Routing Failure Retries Number>
    max_fee: <Maximum Total Fee Tokens>
    [max_timeout]: <Maximum Payment Expiration Height Number>
    mtokens: <Total Millitokens to Send String>
    paths: [{
      channels: [<Standard Format Channel Id String>]
      fee: <Fee Amount Tokens>
      fee_mtokens: <Fee Amount Millitokens String>
      liquidity: <Liquidity Total Tokens>
      relays: [<Relaying Node Public Key Hex String>]
    }]
    payment: <Payment Identifier Hex String>
    [routes]: [[{
      [base_fee_mtokens]: <Base Fee Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <Final CLTV Expiration Blocks Delta Number>
      [fee_rate]: <Fee Rate Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }

  @throws
  <Error Object>

  @returns
  <EventEmitter Object>

  @event 'error'
  <Error Array>

  @event 'failure'
  {}

  @event 'paid'
  {
    secret: <Payment Secret Preimage Hex String>
  }

  @event 'path_success'
  {
    fee: <Fee Paid Tokens Number>
    fee_mtokens: <Fee Paid Millitokens String>
    hops: [{
      channel: <Standard Format Channel Id String>
      fee_mtokens: <Hop Forward Fee Millitokens String>
      forward_mtokens: <Hop Forwarded Millitokens String>
      timeout: <Hop CLTV Expiry Block Height Number>
    }]
    id: <Payment Hash Hex String>
    is_confirmed: <Is Confirmed Bool>
    is_outgoing: <Is Outoing Bool>
    mtokens: <Total Millitokens Sent String>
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
      timeout: <Expiration Block Height Number>
      tokens: <Total Tokens To Pay Number>
    }
    safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
    safe_tokens: <Payment Tokens Rounded Up Number>
    secret: <Payment Secret Preimage Hex String>
    tokens: <Total Tokens Sent Number>
  }

  @event 'paying'
  {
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
      timeout: <Expiration Block Height Number>
      tokens: <Total Tokens To Pay Number>
    }
  }

  @event 'routing_failure'
  {
    [channel]: <Standard Format Channel Id String>
    [height]: <Failure Height Context Number>
    [index]: <Failure Hop Index Number>
    [mtokens]: <Failure Related Millitokens String>
    [policy]: {
      base_fee_mtokens: <Base Fee Millitokens String>
      cltv_delta: <Locktime Delta Number>
      fee_rate: <Fees Charged in Millitokens Per Million Number>
      [is_disabled]: <Channel is Disabled Bool>
      max_htlc_mtokens: <Maximum HLTC Millitokens value String>
      min_htlc_mtokens: <Minimum HTLC Millitokens Value String>
    }
    public_key: <Public Key Hex String>
    reason: <Failure Reason String>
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
      safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
      safe_tokens: <Payment Tokens Rounded Up Number>
      timeout: <Expiration Block Height Number>
      tokens: <Total Tokens To Pay Number>
    }
    [timeout_height]: <Failure Related CLTV Timeout Height Number>
    [update]: {
      chain: <Chain Id Hex String>
      channel_flags: <Channel Flags Number>
      extra_opaque_data: <Extra Opaque Data Hex String>
      message_flags: <Message Flags Number>
      signature: <Channel Update Signature Hex String>
    }
  }

  @event 'success'
  {
    routes: [{
      fee: <Fee Paid Tokens Number>
      fee_mtokens: <Fee Paid Millitokens String>
      hops: [{
        channel: <Standard Format Channel Id String>
        fee_mtokens: <Hop Forward Fee Millitokens String>
        forward_mtokens: <Hop Forwarded Millitokens String>
        timeout: <Hop CLTV Expiry Block Height Number>
      }]
      id: <Payment Hash Hex String>
      is_confirmed: <Is Confirmed Bool>
      is_outgoing: <Is Outoing Bool>
      mtokens: <Total Millitokens Sent String>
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
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
      }
      safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
      safe_tokens: <Payment Tokens Rounded Up Number>
      secret: <Payment Secret Preimage Hex String>
      tokens: <Total Tokens Sent Number>
    }]
  }
*/
module.exports = args => {
  if (!args.destination) {
    throw [400, 'ExpectedDestinationToSubscribeToMultiPathPayment'];
  }

  if (!args.id) {
    throw [400, 'ExpectedPaymentHashToSubscribeToMultiPathPayment'];
  }

  if (!args.lnd) {
    throw [400, 'ExpectedLndToSubscribeToMultiPathPayment'];
  }

  if (args.max_fee === undefined) {
    throw [400, 'ExpectedMaxFeeToSubscribeToMultiPathPayment'];
  }

  if (!args.mtokens) {
    throw [400, 'ExpectedMillitokensToSubscribeToMultiPathPayment'];
  }

  if (!isArray(args.paths)) {
    throw [400, 'ExpectedPathsToSubscribeToMultiPathPayment'];
  }

  if (!args.payment) {
    throw [400, 'ExpectedPaymentIdentifierToSubscribeToMultiPathPayment'];
  }

  const emitter = new EventEmitter();
  const failures = [];
  const ignore = [];
  const {sorted} = sortMultiplePaymentPaths({paths: args.paths});
  const times = args.max_attempts !== undefined ? args.max_attempts : maxAttempts;

  const paths = sorted.map((path, index) => ({index, path}));

  nextTick(() => {
    // An attempt with an unknown outcome is never tried again
    const errorFilter = ([, message]) => message !== unknownOutcomeError;

    return asyncRetry({errorFilter, times}, cbk => {
      const attemptFailures = [];
      const paid = [];
      const paying = [];
      const unknown = [];
      const toPay = paths.filter(path => !ignore.includes(path.index));

      const maximum = sumTokens(toPay.map(n => n.path.liquidity));

      if (BigInt(args.mtokens) > tokensAsMillitokens(maximum)) {
        return cbk([400, 'ExceededMaximumPathsLiquidity', {maximum}]);
      }

      // Split the payment up across the paths
      toPay.forEach(({index, path}) => {
        // Calculate how many mtokens should be used on this path
        const {mtokens} = mtokensForMultiPathPayment({
          paying,
          liquidity: path.liquidity,
          total: args.mtokens,
        });

        // Exit early when there is no more in-flight liquidity needed
        if (!mtokens) {
          return;
        }

        return paying.push({index, mtokens, path});
      });

      return asyncAuto({
        // Calculate the routes for all the paths before paying on any of them
        getRoutes: cbk => {
          return asyncMap(paying, (payment, cbk) => {
            return getRouteForPayment({
              failures,
              cltv_delta: args.cltv_delta || defaultCltvDelta,
              destination: args.destination,
              lnd: args.lnd,
              mtokens: payment.mtokens,
              path: payment.path,
              payment: args.payment,
              routes: args.routes,
              total_mtokens: args.mtokens,
            },
            (err, res) => {
              // Exit early when there is an error getting the route
              if (!!err) {
                return cbk(err);
              }

              return cbk(null, {payment, route: res.route});
            });
          },
          cbk);
        },

        // Check the limits while there is still nothing in flight
        checkLimits: ['getRoutes', ({getRoutes}, cbk) => {
          const routes = getRoutes.map(n => n.route);

          const [timeout] = routes.map(n => n.timeout).filter(timeout => {
            return !!args.max_timeout && timeout > args.max_timeout;
          });

          if (timeout !== undefined) {
            return cbk([503, 'ExceededMaxCltvLimit', {timeout}]);
          }

          // Total fee millitokens required across all the routes
          const required = routes
            .map(n => BigInt(n.fee_mtokens))
            .reduce((sum, n) => sum + n, BigInt(Number()))
            .toString();

          // Check that required fees would not exceed the maximum fee amount
          if (BigInt(required) > tokensAsMillitokens(args.max_fee)) {
            const needed = millitokensAsTokens(required);

            return cbk([503, 'ExceededMaxFeeLimit', {required_fee: needed}]);
          }

          return cbk();
        }],

        // Pay on all the routes and wait until every payment is resolved
        pay: ['checkLimits', 'getRoutes', ({getRoutes}, cbk) => {
          return asyncMap(getRoutes, ({payment, route}, cbk) => {
            // Put the payment into flight
            const sub = subscribeToPayViaRoutes({
              id: args.id,
              lnd: args.lnd,
              routes: [route],
            });

            // Continue when it is not known if the payment was sent
            sub.on('error', err => {
              unknown.push(payment);

              return cbk();
            });

            // Continue when the payment failed
            sub.on('failure', () => {
              return cbk();
            });

            // Announce that a route is going out
            sub.on('paying', ({route}) => emitter.emit('paying', {route}));

            // The route ended in a failure
            sub.on('routing_failure', failure => {
              attemptFailures.push(failure);

              // Exit early when the overall payment entered terminal condition
              if (failure.reason === 'MppTimeout') {
                return;
              }

              // Exit early when the payment is rejected
              if (failure.reason === 'UnknownPaymentHash') {
                return;
              }

              ignore.push(payment.index);

              // Record specific routing failure details
              failures.push(failure);

              // Notify listeners that a path failed
              emitter.emit('routing_failure', failure);

              return;
            });

            // The route ended in a success
            sub.on('success', success => {
              // Announce the first successful shard that indicates payment
              if (!paid.length) {
                emitter.emit('paid', {secret: success.secret});
              }

              // Record that this payment was completed
              paid.push(payment);

              // Announce a path was successful
              emitter.emit('path_success', {success});

              return cbk(null, success);
            });

            return;
          },
          cbk);
        }],

        // Look the payment up in LND when a payment may or may not be sent
        getOutcome: ['pay', ({}, cbk) => {
          // Exit early when every payment is known to be settled or failed
          if (!unknown.length) {
            return cbk(null, {value: {}});
          }

          return asyncReflect(getSentPaymentOutcome)({
            id: args.id,
            lnd: args.lnd,
            timeout_ms: args.lookup_timeout_ms,
          },
          cbk);
        }],
      },
      (err, res) => {
        // Exit early on an error, which only happens with nothing in flight
        if (!!err) {
          return cbk(err);
        }

        // Exit with error when what was sent could still be in flight
        if (!!res.getOutcome.error) {
          return cbk([503, unknownOutcomeError, {err: res.getOutcome.error}]);
        }

        const {payment} = res.getOutcome.value;

        // Exit early when LND shows that the payment settled
        if (!!payment) {
          // Announce the payment when no path announced it
          if (!paid.length) {
            emitter.emit('paid', {secret: payment.secret});
          }

          // The paths that LND paid over are the routes of the payment
          const routes = payment.paths.map(route => ({
            route,
            confirmed_at: payment.confirmed_at,
            fee: route.fee,
            fee_mtokens: route.fee_mtokens,
            hops: route.hops,
            id: payment.id,
            mtokens: route.mtokens,
            safe_fee: route.safe_fee,
            safe_tokens: route.safe_tokens,
            secret: payment.secret,
            tokens: route.tokens,
          }));

          return cbk(null, {routes});
        }

        // Exit early with error when there was a Multi-Path Timeout
        if (!!attemptFailures.find(n => isMppTimeout(n))) {
          return cbk([503, 'MultiPathPaymentTimeoutFailure']);
        }

        // Exit early when there was an end rejection
        if (!!attemptFailures.find(n => isRejected(n))) {
          return cbk([503, 'PaymentRejectedByDestination']);
        }

        const routingFails = attemptFailures.filter(n => !isMppTimeout(n));

        // Exit with error when all the shards failed to reach the end
        if (routingFails.length === paying.length) {
          return cbk([503, 'RoutingFailureAttemptingMultiPathPayment']);
        }

        return cbk(null, {routes: res.pay.filter(n => !!n)});
      });
    },
    (err, res) => {
      // Exit early when there is an error but no listeners for errors
      if (!!err && !emitter.listenerCount('error')) {
        return;
      }

      if (!!err) {
        return emitter.emit('error', err);
      }

      // Exit early with failure when there are no successful payment paths
      if (!res.routes.length) {
        return emitter.emit('failure', {});
      }

      return emitter.emit('success', {routes: res.routes});
    });
  });

  return emitter;
};
