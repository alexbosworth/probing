const asyncAuto = require('async/auto');
const asyncReflect = require('async/reflect');
const {returnResult} = require('asyncjs-util');

const findMaxPayable = require('./../liquidity/find_max_payable');

const feeIncreasedError = 'FeeIncreasedOnChannel';
const {isArray} = Array;
const maxHeightError = 'ExceededMaxTimeoutHeight';
const mtokensAsTokens = n => Number(BigInt(n) / BigInt(1e3));

/** Get the most a route can carry

  A route where a fee went up during the search is treated as carrying nothing

  {
    cltv_delta: <Final CLTV Delta Number>
    [delay]: <Evaluation Delay Milliseconds Number>
    emitter: <EventEmitter Object>
    hops: [{
      channel: <Standard Format Channel Id String>
      public_key: <Public Key Hex String>
    }]
    lnd: <Authenticated LND API Object>
    max_mtokens: <Most To Pay Millitokens String>
    [max_timeout_height]: <Maximum CLTV Timeout Height Number>
    min_mtokens: <Minimum Single Payment Millitokens String>
    payment: <Payment Identifier Hex String>
    [routes]: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }

  @returns via cbk or Promise
  {
    [fee_mtokens]: <Route Fee Millitokens String>
    [min_fee_mtokens]: <Route Fee At The Minimum Payment Millitokens String>
    [mtokens]: <Most The Route Carries Millitokens String>
  }
*/
module.exports = (args, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Search for the most the route can carry
      findMax: cbk => {
        return asyncReflect(findMaxPayable)({
          accuracy: mtokensAsTokens(args.min_mtokens),
          cltv: args.cltv_delta,
          delay: args.delay,
          emitter: args.emitter,
          hops: args.hops,
          lnd: args.lnd,
          max: mtokensAsTokens(args.max_mtokens),
          max_timeout_height: args.max_timeout_height,
          minimum: mtokensAsTokens(args.min_mtokens),
          payment: args.payment,
          routes: args.routes,
        },
        cbk);
      },

      // The route carries what it sends, less the fees on the way
      max: ['findMax', ({findMax}, cbk) => {
        // Exit early when a fee went up during the search
        if (isArray(findMax.error) && findMax.error[1] === feeIncreasedError) {
          return cbk(null, {});
        }

        // Exit early when the route goes over the max timeout height
        if (isArray(findMax.error) && findMax.error[1] === maxHeightError) {
          return cbk(findMax.error);
        }

        if (!!findMax.error) {
          return cbk([503, 'FindMaxPayableErr', {err: findMax.error}]);
        }

        // Exit early when nothing is payable on the route
        if (!findMax.value.maximum) {
          return cbk(null, {});
        }

        const {route} = findMax.value;

        const carry = BigInt(route.mtokens) - BigInt(route.fee_mtokens);

        return cbk(null, {
          fee_mtokens: route.fee_mtokens,
          min_fee_mtokens: findMax.value.minimum_fee_mtokens,
          mtokens: carry.toString(),
        });
      }],
    },
    returnResult({reject, resolve, of: 'max'}, cbk));
  });
};
