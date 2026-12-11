const asyncAuto = require('async/auto');
const asyncTimeout = require('async/timeout');
const {getRouteThroughHops} = require('ln-service');
const {getWalletInfo} = require('ln-service');
const {payViaRoutes} = require('ln-service');
const {returnResult} = require('asyncjs-util');
const {routeFromChannels} = require('ln-service');

const invalidCltvExpiry = 'IncorrectCltvExpiry';
const invalidPaymentMessage = 'UnknownPaymentHash';
const {isArray} = Array;
const mtokensFromTokens = tokens => (BigInt(tokens) * BigInt(1e3)).toString();
const pathfindingTimeoutMs = 1000 * 60 * 90;
const payWithTimeout = timeout => asyncTimeout(payViaRoutes, timeout);

/** Find out if route is payable

  {
    channels: [{
      capacity: <Maximum Tokens Number>
      destination: <Next Node Public Key Hex String>
      id: <Standard Format Channel Id String>
      policies: [{
        base_fee_mtokens: <Base Fee Millitokens String>
        cltv_delta: <Locktime Delta Number>
        fee_rate: <Fees Charged Per Million Tokens Number>
        is_disabled: <Channel Is Disabled Bool>
        min_htlc_mtokens: <Minimum HTLC Millitokens Value String>
        public_key: <Node Public Key String>
      }]
    }]
    cltv: <Final CLTV Delta Number>
    lnd: <Authenticated LND API Object>
    [max_timeout_height]: <Maximum CLTV Timeout Height Number>
    [mtokens]: <Payable Millitokens String>
    [payment]: <Payment Identifier Hex String>
    timeout: <Path Attempt Timeout Milliseconds Number>
    [tokens]: <Payable Tokens Number>
  }

  @returns via cbk or Promise
  {
    is_payable: <Route is Payable Bool>
    route: {
      fee: <Route Fee Tokens Number>
      fee_mtokens: <Route Fee Millitokens String>
      hops: [{
        channel: <Standard Format Channel Id String>
        fee: <Fee Number>
        fee_mtokens: <Fee Millitokens String>
        forward: <Forward Tokens Number>
        forward_mtokens: <Forward Millitokens String>
        public_key: <Forward Edge Public Key Hex String>
        timeout: <Timeout Block Height Number>
      }]
      [messages]: [{
        type: <Message Type Number String>
        value: <Message Raw Value Hex Encoded String>
      }]
      mtokens: <Total Fee-Inclusive Millitokens String>
      [payment]: <Payment Identifier Hex String>
      safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
      safe_tokens: <Payment Tokens Rounded Up Number>
      timeout: <Route Timeout Height Number>
      tokens: <Total Fee-Inclusive Tokens Number>
      [total_mtokens]: <Payment Total Millitokens String>
    }
  }
*/
module.exports = (args, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Check arguments
      validate: cbk => {
        if (!isArray(args.channels)) {
          return cbk([400, 'ExpectedArrayOfChannelsToTestRoutePayable']);
        }

        if (!args.cltv) {
          return cbk([400, 'ExpectedFinalCltvDeltaToTestRoutePayable']);
        }

        if (!args.lnd) {
          return cbk([400, 'ExpectedLndToTestRoutePayable']);
        }

        if (!args.mtokens && !args.tokens) {
          return cbk([400, 'ExpectedMTokensOrTokensToTestRoutePayable']);
        }

        return cbk();
      },

      // Get current height
      getHeight: cbk => getWalletInfo({lnd: args.lnd}, cbk),

      // The amount to send, which is the total when there is a payment id
      amount: ['validate', ({}, cbk) => {
        return cbk(null, args.mtokens || mtokensFromTokens(args.tokens));
      }],

      // Build a route
      getRoute: ['amount', ({amount}, cbk) => {
        const [firstHop] = args.channels;

        return getRouteThroughHops({
          cltv_delta: args.cltv,
          lnd: args.lnd,
          mtokens: amount,
          outgoing_channel: firstHop.id,
          payment: args.payment,
          public_keys: args.channels.map(n => n.destination),
          total_mtokens: !!args.payment ? amount : undefined,
        },
        (err, res) => {
          // Exit early when there is an error and use local route calculation
          if (!!err) {
            return cbk();
          }

          return cbk(null, res.route);
        });
      }],

      // Assemble route
      route: ['amount', 'getHeight', ({amount, getHeight}, cbk) => {
        const {route} = routeFromChannels({
          channels: args.channels,
          cltv_delta: args.cltv,
          height: getHeight.current_block_height,
          mtokens: amount,
          payment: args.payment,
          total_mtokens: !!args.payment ? amount : undefined,
        });

        return cbk(null, route);
      }],

      // Attempt the route
      attempt: ['getRoute', 'route', ({getRoute, route}, cbk) => {
        const attempting = getRoute || route;
        const maxHeight = args.max_timeout_height;

        // Exit early when the route would lock funds for too long
        if (!!maxHeight && attempting.timeout > maxHeight) {
          const {timeout} = attempting;

          return cbk([503, 'ExceededMaxTimeoutHeight', {timeout}]);
        }

        return payWithTimeout(args.timeout || pathfindingTimeoutMs)({
          lnd: args.lnd,
          pathfinding_timeout: pathfindingTimeoutMs,
          routes: [attempting],
        },
        err => {
          // Exit early when there is no failure that says how the probe went
          if (!isArray(err)) {
            return cbk(null, {is_payable: false});
          }

          const [, code] = err;

          if (code === invalidCltvExpiry) {
            return cbk([503, 'UnexpectedErrorCode', {err}]);
          }

          // Exit early when the probe failed in a way that is not payable
          if (code !== invalidPaymentMessage) {
            return cbk(null, {is_payable: false});
          }

          const [,, {failures}] = err;

          const [[,, {index}]] = failures.slice().reverse();

          // Only the end of the route can say that the probe reached it
          const isPayable = index === attempting.hops.length;

          return cbk(null, {
            is_payable: isPayable,
            route: isPayable ? attempting : undefined,
          });
        });
      }],
    },
    returnResult({reject, resolve, of: 'attempt'}, cbk));
  });
};
