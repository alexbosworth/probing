const asyncAuto = require('async/auto');
const {returnResult} = require('asyncjs-util');
const {subscribeToPastPayment} = require('ln-service');

const defaultTimeoutMs = 1000 * 30;
const isHash = n => !!n && /^[0-9A-F]{64}$/i.test(n);
const notFoundError = 'SentPaymentNotFound';

/** Get the outcome of a payment that may have been sent

  {
    id: <Payment Hash Hex String>
    lnd: <Authenticated LND API Object>
    [timeout_ms]: <Wait For Payment Status Milliseconds Number>
  }

  @returns via cbk or Promise
  {
    [failed]: {
      is_insufficient_balance: <Failed Due To Lack of Balance Bool>
      is_invalid_payment: <Failed Due to Payment Rejected At Destination Bool>
      is_pathfinding_timeout: <Failed Due to Pathfinding Timeout Bool>
      is_route_not_found: <Failed Due to Absence of Path Through Graph Bool>
    }
    [payment]: {
      confirmed_at: <Payment Confirmed At ISO 8601 Date String>
      id: <Payment Hash Hex String>
      paths: [{
        fee: <Total Fee Tokens Paid Number>
        fee_mtokens: <Total Fee Millitokens Paid String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Tokens Rounded Down Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        mtokens: <Total Millitokens Paid String>
        safe_fee: <Total Fee Tokens Paid Rounded Up Number>
        safe_tokens: <Total Tokens Paid, Rounded Up Number>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens Paid Rounded Down Number>
      }]
      secret: <Payment Preimage Hex String>
    }
  }
*/
module.exports = (args, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Check arguments
      validate: cbk => {
        if (!isHash(args.id)) {
          return cbk([400, 'ExpectedPaymentHashToGetSentPaymentOutcome']);
        }

        if (!args.lnd) {
          return cbk([400, 'ExpectedLndToGetSentPaymentOutcome']);
        }

        return cbk();
      },

      // Start following the payment in LND
      subscribe: ['validate', ({}, cbk) => {
        const {id, lnd} = args;

        try {
          return cbk(null, subscribeToPastPayment({id, lnd}));
        } catch (err) {
          return cbk([400, 'ExpectedLndThatTracksPaymentsToGetSentPayment']);
        }
      }],

      // Follow the payment until it settles or fails
      outcome: ['subscribe', ({subscribe}, cbk) => {
        const sub = subscribe;
        const timeoutMs = args.timeout_ms || defaultTimeoutMs;
        let timer;

        const finished = (err, res) => {
          clearTimeout(timer);

          sub.removeAllListeners();

          return cbk(err, res);
        };

        // LND is silent about a payment with nothing in flight and no result
        const startTimer = () => {
          clearTimeout(timer);

          timer = setTimeout(() => {
            return finished([503, 'TimedOutWaitingForOutcomeOfPayment']);
          },
          timeoutMs);

          return;
        };

        startTimer();

        sub.once('confirmed', payment => finished(null, {payment}));
        sub.once('end', () => finished([503, 'UnknownOutcomeOfPayment']));

        sub.once('error', err => {
          const [, message] = err;

          // Exit early when LND has no record of the payment
          if (message === notFoundError) {
            return finished(null, {});
          }

          return finished(err);
        });

        sub.once('failed', failed => finished(null, {failed}));

        // HTLCs that are in flight are waited on for as long as they take
        sub.on('paying', () => clearTimeout(timer));

        // An HTLC failing may leave the payment with nothing in flight
        sub.on('routing_failure', () => startTimer());

        return;
      }],
    },
    returnResult({reject, resolve, of: 'outcome'}, cbk));
  });
};
