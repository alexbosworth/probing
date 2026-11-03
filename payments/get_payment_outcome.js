const asyncAuto = require('async/auto');
const asyncReflect = require('async/reflect');
const {getPayment} = require('ln-service');
const {returnResult} = require('asyncjs-util');
const {subscribeToPastPayment} = require('ln-service');

const {isArray} = Array;
const isHash = n => !!n && /^[0-9A-F]{64}$/i.test(n);
const notFoundError = 'SentPaymentNotFound';

/** Get the outcome of a payment

  A payment that is still in flight is waited on until it settles or fails

  {
    id: <Payment Hash Hex String>
    lnd: <Authenticated LND API Object>
  }

  @returns via cbk or Promise
  {
    [failed]: {
      is_insufficient_balance: <Failed Due To Lack of Balance Bool>
      is_invalid_payment: <Failed Due to Payment Rejected At Destination Bool>
      is_pathfinding_timeout: <Failed Due to Pathfinding Timeout Bool>
      is_route_not_found: <Failed Due to Absence of Path Through Graph Bool>
    }
    is_found: <LND Has A Record Of The Payment Bool>
    [payment]: {
      fee_mtokens: <Total Fee Millitokens Paid String>
      id: <Payment Hash Hex String>
      mtokens: <Total Millitokens Paid String>
      secret: <Payment Preimage Hex String>
    }
  }
*/
module.exports = ({id, lnd}, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Check arguments
      validate: cbk => {
        if (!isHash(id)) {
          return cbk([400, 'ExpectedPaymentHashToGetPaymentOutcome']);
        }

        if (!lnd) {
          return cbk([400, 'ExpectedLndToGetPaymentOutcome']);
        }

        return cbk();
      },

      // Look up LND's record of the payment
      getRecord: ['validate', ({}, cbk) => {
        return asyncReflect(getPayment)({id, lnd}, cbk);
      }],

      // What LND's record of the payment says
      record: ['getRecord', ({getRecord}, cbk) => {
        // Exit early when LND has no record of the payment
        if (isArray(getRecord.error) && getRecord.error[1] === notFoundError) {
          return cbk(null, {});
        }

        if (!!getRecord.error) {
          return cbk(getRecord.error);
        }

        return cbk(null, {
          failed: getRecord.value.failed,
          is_pending: getRecord.value.is_pending,
          payment: getRecord.value.payment,
        });
      }],

      // Wait for a payment that is still in flight to settle or fail
      waitForOutcome: ['record', ({record}, cbk) => {
        // Exit early when the payment is not in flight
        if (!record.is_pending) {
          return cbk(null, record);
        }

        const sub = subscribeToPastPayment({id, lnd});

        const finished = (err, res) => {
          sub.removeAllListeners();

          return cbk(err, res);
        };

        sub.once('confirmed', payment => finished(null, {payment}));
        sub.once('end', () => finished([503, 'UnknownOutcomeOfPayment']));
        sub.once('error', err => finished(err));
        sub.once('failed', failed => finished(null, {failed}));

        return;
      }],

      // Final outcome of the payment
      outcome: ['waitForOutcome', ({waitForOutcome}, cbk) => {
        return cbk(null, {
          failed: waitForOutcome.failed || undefined,
          is_found: !!waitForOutcome.failed || !!waitForOutcome.payment,
          payment: waitForOutcome.payment || undefined,
        });
      }],
    },
    returnResult({reject, resolve, of: 'outcome'}, cbk));
  });
};
