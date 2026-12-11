const asyncAuto = require('async/auto');
const asyncMap = require('async/map');
const {getChannel} = require('ln-service');
const {getMaximum} = require('asyncjs-util');
const {parsePaymentRequest} = require('ln-service');
const {returnResult} = require('asyncjs-util');

const {channelsFromHints} = require('./../routing');
const {getPoliciesForChannels} = require('./../graph');
const {isRoutePayable} = require('./../routing');
const {maxHtlcAcrossRoute} = require('./../graph');

const defaultAccuracy = 50000;
const defaultAttemptDelayMs = 1000 * 1;
const {isArray} = Array;
const from = 1;
const {min} = Math;
const nextAttemptDelayMs = 1000 * 1;
const to = tokens => Math.max(2, tokens - Math.round(Math.random() * 20000));

/** Find max routable

  A given minimum is probed first, and the search goes up from it if it pays

  {
    [accuracy]: <Search Precision Tokens Number>
    cltv: <Final CLTV Delta Number>
    [delay]: <Attempt Delay Milliseconds Number>
    emitter: <EventEmitter Object>
    hops: [{
      channel: <Standard Format Channel Id String>
      public_key: <Forward to Public Key With Hex String>
    }]
    lnd: <Authenticated LND API Object>
    logger: <Winston Logger Object>
    max: <Max Attempt Tokens Number>
    [max_timeout_height]: <Maximum CLTV Timeout Height Number>
    [minimum]: <Minimum To Probe First Tokens Number>
    [payment]: <Payment Identifier Hex String>
    [request]: <BOLT 11 Payment Request String>
    [routes]: [[{
      base_fee_mtokens: <Base Routing Fee In Millitokens Number>
      channel: <Standard Format Channel Id String>
      cltv_delta: <CLTV Blocks Delta Number>
      fee_rate: <Fee Rate In Millitokens Per Million Number>
      public_key: <Public Key Hex String>
    }]]
  }

  @returns via cbk or Promise
  {
    [maximum]: <Maximum Routeable Tokens Number>
    [minimum_fee_mtokens]: <Route Fee At Known Minimum Millitokens String>
    [route]: {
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
      mtokens: <Total Fee-Inclusive Millitokens String>
      timeout: <Route Timeout Height Number>
      tokens: <Total Fee-Inclusive Tokens Number>
    }
  }
*/
module.exports = (args, cbk) => {
  const accuracy = args.accuracy || defaultAccuracy;
  const {cltv, delay, emitter, hops, lnd, max, request, routes} = args;
  const isKnownMinimum = args.minimum !== undefined;

  const attemptDelayMs = delay || defaultAttemptDelayMs;

  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Check arguments
      validate: cbk => {
        if (!(accuracy > Number())) {
          return cbk([400, 'ExpectedPositiveAccuracyToFindMaxPayable']);
        }

        if (isKnownMinimum && !(args.minimum > Number())) {
          return cbk([400, 'ExpectedPositiveMinimumToFindMaxPayable']);
        }

        if (!cltv) {
          return cbk([400, 'ExpectedFinalCltvToFindMaxPayable']);
        }

        if (!emitter) {
          return cbk([400, 'ExpectedEmitterToFindMaxPayable']);
        }

        if (!isArray(hops)) {
          return cbk([400, 'ExpectedArrayOfHopsToFindMaxPayable']);
        }

        if (!!hops.find(({channel}) => !channel)) {
          return cbk([400, 'ExpectedChannelsInHopsToFindMaxPayable']);
        }

        if (!!hops.find(n => !n.public_key)) {
          return cbk([400, 'ExpectedPublicKeyInHopsToFindMaxPayable']);
        }

        if (!lnd) {
          return cbk([400, 'ExpectedLndToFindMaxPayableAmount']);
        }

        if (!max) {
          return cbk([400, 'ExpectedMaxLimitTokensToFindMaxPayable']);
        }

        return cbk();
      },

      // Get channels
      getChannels: ['validate', ({}, cbk) => {
        const {channels} = channelsFromHints({request, routes});

        return getPoliciesForChannels({channels, hops, lnd}, cbk);
      }],

      // Determine if route is payable with a reasonable amount
      isMinimallyPayable: ['getChannels', ({getChannels}, cbk) => {
        const {channels} = getChannels;

        // A known minimum is probed exactly, otherwise a varied small amount
        const tokens = isKnownMinimum ? args.minimum : to(accuracy);

        // A known minimum is the first amount evaluated
        if (isKnownMinimum) {
          emitter.emit('evaluating', {tokens});
        }

        return isRoutePayable({
          channels,
          cltv,
          lnd,
          tokens,
          max_timeout_height: args.max_timeout_height,
          payment: args.payment,
        },
        cbk);
      }],

      // The most to try is the max that fits within the route max HTLC
      highest: ['getChannels', ({getChannels}, cbk) => {
        const routeMax = maxHtlcAcrossRoute({channels: getChannels.channels});

        return cbk(null, min(routeMax.max_htlc_tokens, max));
      }],

      // Try the most first when searching up from a known minimum
      tryHighest: [
        'getChannels',
        'highest',
        'isMinimallyPayable',
        ({getChannels, highest, isMinimallyPayable}, cbk) =>
      {
        // Exit early when there is no payable minimum to search up from
        if (!isKnownMinimum || !isMinimallyPayable.is_payable) {
          return cbk(null, {});
        }

        // Exit early when there is no room above the minimum
        if (highest <= args.minimum) {
          return cbk(null, {});
        }

        emitter.emit('evaluating', {tokens: highest});

        return isRoutePayable({
          cltv,
          lnd,
          channels: getChannels.channels,
          max_timeout_height: args.max_timeout_height,
          payment: args.payment,
          tokens: highest,
        },
        cbk);
      }],

      // Wait after trying the most, before searching any further
      delayAfterHighest: ['tryHighest', ({tryHighest}, cbk) => {
        // Exit early when the most was not tried
        if (tryHighest.is_payable === undefined) {
          return cbk();
        }

        // Exit early when the most is payable, since nothing else is probed
        if (!!tryHighest.is_payable) {
          return cbk();
        }

        return setTimeout(cbk, attemptDelayMs);
      }],

      // Find maximum
      findMax: [
        'delayAfterHighest',
        'getChannels',
        'highest',
        'isMinimallyPayable',
        'tryHighest',
        ({getChannels, highest, isMinimallyPayable, tryHighest}, cbk) =>
      {
        if (!isMinimallyPayable.is_payable) {
          return cbk(null, {maximum: Number()});
        }

        // Exit early when the most that could be tried is payable
        if (!!tryHighest.route) {
          return cbk(null, {
            maximum: highest,
            minimum_fee_mtokens: isMinimallyPayable.route.fee_mtokens,
            route: tryHighest.route,
          });
        }

        const {channels} = getChannels;
        const limit = Math.max(accuracy + accuracy, to(highest));
        const routes = [];

        // A known minimum is payable and the search goes up from it
        let isPayable = isKnownMinimum ? args.minimum : false;

        if (isKnownMinimum) {
          routes.push(isMinimallyPayable.route);
        }

        // Without a known minimum the search is up to a varied upper limit
        const range = {
          from: isKnownMinimum ? args.minimum : from,
          to: isKnownMinimum ? Math.max(args.minimum, highest) : limit,
        };

        return getMaximum({accuracy, ...range}, ({cursor}, cbk) => {
          const tokens = cursor;

          // Emit evaluating
          emitter.emit('evaluating', {tokens});

          return isRoutePayable({
            channels,
            cltv,
            lnd,
            tokens,
            max_timeout_height: args.max_timeout_height,
            payment: args.payment,
          },
          (err, res) => {
            // Exit early when there is an error probing the route
            if (!!err) {
              return cbk(err);
            }

            if (!!res.is_payable) {
              routes.push(res.route);
            }

            isPayable = !!res.is_payable ? tokens : isPayable;

            return setTimeout(() => cbk(null, res.is_payable), attemptDelayMs);
          });
        },
        (err, res) => {
          if (!!err) {
            return cbk(err);
          }

          if (!isPayable) {
            return cbk(null, {maximum: Number()});
          }

          const [route] = routes.sort((a, b) => a.tokens - b.tokens).reverse();

          // Exit early with the most that was payable above a known minimum
          if (isKnownMinimum) {
            return cbk(null, {
              route,
              maximum: isPayable,
              minimum_fee_mtokens: isMinimallyPayable.route.fee_mtokens,
            });
          }

          return cbk(null, {route, maximum: res.maximum});
        });
      }],

      // Get channels again to confirm policies are consistent
      refetchChannels: ['findMax', ({}, cbk) => {
        const {channels} = channelsFromHints({request, routes});

        return getPoliciesForChannels({channels, hops, lnd}, cbk);
      }],

      // Check that policies remained consistent
      checkPolicies: [
        'getChannels',
        'refetchChannels',
        ({getChannels, refetchChannels}, cbk) =>
      {
        const {channels} = getChannels;

        // Find a channel where the fee increased from the start
        const feeIncrease = refetchChannels.channels.find(channel => {
          const [currentA, currentB] = channel.policies;
          const {policies} = channels.find(n => n.id === channel.id);

          const [initialA, initialB] = policies;

          if (currentA.base_fee_mtokens !== initialA.base_fee_mtokens) {
            return true;
          }

          if (currentB.base_fee_mtokens !== initialB.base_fee_mtokens) {
            return true;
          }

          if (currentA.fee_rate > initialA.fee_rate) {
            return true;
          }

          if (currentB.fee_rate > initialB.fee_rate) {
            return true;
          }

          return false;
        });

        // Exit with error when there was a fee increase on a channel
        if (!!feeIncrease) {
          return cbk([503, 'FeeIncreasedOnChannel', {id: feeIncrease.id}]);
        }

        return cbk();
      }],
    },
    returnResult({reject, resolve, of: 'findMax'}, cbk));
  });
};
