const asyncAuto = require('async/auto');
const {returnResult} = require('asyncjs-util');

const invoiceFromResponse = require('./invoice_from_response');

const passedErrors = ['BlindedPathsNotSupported', 'UnexpectedInvoiceAmount'];

/** Wait for an invoice for an amount and check that it can be paid

  {
    mtokens: <Invoice Amount Millitokens String>
    paid: [<Paid Payment Hash Hex String>]
    waitForInvoice: <Wait Function> ({mtokens}, (err, {err, res}) => {})
  }

  @returns via cbk or Promise
  {
    [invoice]: {
      cltv_delta: <Final CLTV Delta Number>
      destination: <Destination Public Key Hex String>
      expires_at: <Expires At ISO 8601 Date String>
      features: [{
        bit: <Feature Bit Number>
      }]
      id: <Payment Hash Hex String>
      mtokens: <Invoice Millitokens String>
      payment: <Payment Identifier Hex String>
      [routes]: [[{
        [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
        [channel]: <Standard Format Channel Id String>
        [cltv_delta]: <CLTV Blocks Delta Number>
        [fee_rate]: <Fee Rate In Millitokens Per Million Number>
        public_key: <Forward Edge Public Key Hex String>
      }]]
    }
    [is_amount_too_high]: <Amount Was Turned Down Bool>
  }
*/
module.exports = ({mtokens, paid, waitForInvoice}, cbk) => {
  return new Promise((resolve, reject) => {
    return asyncAuto({
      // Wait for an invoice
      getAnswer: cbk => waitForInvoice({mtokens}, cbk),

      // Check the invoice
      invoice: ['getAnswer', ({getAnswer}, cbk) => {
        // Exit early when there was an error getting the invoice
        if (!!getAnswer.err) {
          return cbk([503, 'WaitingForInvoiceErr', {err: getAnswer.err}]);
        }

        const response = getAnswer.res;

        // Exit early when the amount was turned down
        if (!!response && !!response.is_amount_too_high) {
          return cbk(null, {is_amount_too_high: true});
        }

        const checked = (() => {
          try {
            return invoiceFromResponse({mtokens, paid, response});
          } catch (err) {
            return {err};
          }
        })();

        // Exit early when the invoice has an issue that is passed back as is
        if (!!checked.err && passedErrors.includes(checked.err.message)) {
          return cbk([503, checked.err.message]);
        }

        // Exit early when the invoice cannot be paid
        if (!!checked.err) {
          return cbk([503, 'InvalidInvoice', {reason: checked.err.message}]);
        }

        return cbk(null, {invoice: checked});
      }],
    },
    returnResult({reject, resolve, of: 'invoice'}, cbk));
  });
};
