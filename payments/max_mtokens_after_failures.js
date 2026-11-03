const nextInvoiceMtokens = require('./next_invoice_mtokens');

/** Determine the most to pay after a payment failed

  {
    [failed]: <Smallest Failed Payment Millitokens String>
    min_mtokens: <Minimum Single Payment Millitokens String>
    [settled]: <Largest Settled Payment Millitokens String>
  }

  @returns
  {
    [mtokens]: <Most To Pay Millitokens String>
  }
*/
module.exports = args => {
  // Exit early when no payment failed
  if (!args.failed) {
    return {};
  }

  const failed = BigInt(args.failed);

  // A settled amount at or above a failed amount was proved wrong as well
  const isSettledValid = !!args.settled && BigInt(args.settled) < failed;

  const floor = isSettledValid ? args.settled : undefined;

  const search = nextInvoiceMtokens({
    accepted: floor,
    min_mtokens: args.min_mtokens,
    rejected: args.failed,
  });

  // Exit early when there is an amount left to search
  if (!!search.mtokens) {
    return {mtokens: search.mtokens};
  }

  // Exit early when the search ended at an amount that is known to settle
  if (!!floor && BigInt(floor) >= BigInt(args.min_mtokens)) {
    return {mtokens: floor};
  }

  // Otherwise a minimum payment is tried again
  return {mtokens: args.min_mtokens};
};
