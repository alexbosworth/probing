const asyncAuto = require('async/auto');
const asyncReflect = require('async/reflect');
const {getPayment} = require('ln-service');
const {returnResult} = require('asyncjs-util');

const {isArray} = Array;
const isHash = n => !!n && /^[0-9A-F]{64}$/i.test(n);
const notFoundError = 'SentPaymentNotFound';

/** Get the status of a payment

  A payment that is still in flight is not waited on

  {
    id: <Payment Hash Hex String>
    lnd: <Authenticated LND API Object>
  }

  @returns via cbk or Promise
  {
    is_confirmed: <Payment Settled Bool>
    is_failed: <Payment Failed Bool>
    is_found: <LND Has A Record Of A Payment Bool>
    is_pending: <Payment Is In Flight Bool>
  }
*/
module.exports = ({id, lnd}, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Check arguments
      validate: cbk => {
        if (!isHash(id)) {
          return cbk([400, 'ExpectedPaymentHashToGetPaymentStatus']);
        }

        if (!lnd) {
          return cbk([400, 'ExpectedLndToGetPaymentStatus']);
        }

        return cbk();
      },

      // Look up LND's record of the payment
      getRecord: ['validate', ({}, cbk) => {
        return asyncReflect(getPayment)({id, lnd}, cbk);
      }],

      // What LND's record of the payment says
      record: ['getRecord', ({getRecord}, cbk) => {
        // Exit early when LND has no record of a payment
        if (isArray(getRecord.error) && getRecord.error[1] === notFoundError) {
          return cbk(null, {
            is_confirmed: false,
            is_failed: false,
            is_found: false,
            is_pending: false,
          });
        }

        if (!!getRecord.error) {
          return cbk(getRecord.error);
        }

        return cbk(null, {
          is_confirmed: !!getRecord.value.is_confirmed,
          is_failed: !!getRecord.value.is_failed,
          is_found: true,
          is_pending: !!getRecord.value.is_pending,
        });
      }],
    },
    returnResult({reject, resolve, of: 'record'}, cbk));
  });
};
