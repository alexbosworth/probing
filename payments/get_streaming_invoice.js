const asyncAuto = require('async/auto');
const {returnResult} = require('asyncjs-util');

const nextInvoiceMtokens = require('./next_invoice_mtokens');
const waitForStreamingInvoice = require('./wait_for_streaming_invoice');

const larger = (a, b) => !a || BigInt(b.mtokens) >= BigInt(a.mtokens) ? b : a;
const wholeTokens = n => (BigInt(n) - BigInt(n) % BigInt(1e3)).toString();

/** Get an invoice for an amount

  Lower amounts are asked for when an amount is turned down

  {
    min_mtokens: <Minimum Single Payment Millitokens String>
    mtokens: <Invoice Amount Millitokens String>
    paid: [<Paid Payment Hash Hex String>]
    waitForInvoice: <Wait Function> ({mtokens}, (err, {err, res}) => {})
  }

  @returns via cbk or Promise
  {
    invoice: {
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
    [limit]: <Most The Destination Accepted Millitokens String>
  }
*/
module.exports = (args, cbk) => {
  return new Promise((resolve, reject) => {
    // Wait for an invoice for an amount, then keep going until the search ends
    const searchFrom = ({accepted, floor, mtokens, rejected}, cbk) => {
      return waitForStreamingInvoice({
        mtokens,
        paid: args.paid,
        waitForInvoice: args.waitForInvoice,
      },
      (err, res) => {
        if (!!err) {
          return cbk(err);
        }

        const {invoice} = res;

        // The search continues between accepted and turned down amounts
        const found = {
          accepted: !invoice ? accepted : larger(accepted, invoice),
          floor: !!invoice ? mtokens : floor,
          rejected: !!res.is_amount_too_high ? mtokens : rejected,
        };

        // Exit early when nothing was turned down
        if (found.rejected === undefined) {
          return cbk(null, found);
        }

        const next = nextInvoiceMtokens({
          accepted: found.floor,
          min_mtokens: args.min_mtokens,
          rejected: found.rejected,
        });

        // Exit early when the search is over
        if (!next.mtokens) {
          return cbk(null, found);
        }

        // The next amount to ask for is in whole tokens
        return searchFrom({...found, mtokens: wholeTokens(next.mtokens)}, cbk);
      });
    };

    return asyncAuto({
      // Ask for invoices until an amount is accepted or the search is over
      search: cbk => searchFrom({mtokens: wholeTokens(args.mtokens)}, cbk),

      // Use the largest invoice that was made, with any limit that was found
      invoice: ['search', ({search}, cbk) => {
        // Exit early when not even a minimum payment was accepted
        if (!search.accepted) {
          return cbk([503, 'NoInvoiceFound']);
        }

        // A limit is known when an amount was turned down
        const limit = search.rejected === undefined ? undefined : search.floor;

        return cbk(null, {limit, invoice: search.accepted});
      }],
    },
    returnResult({reject, resolve, of: 'invoice'}, cbk));
  });
};
