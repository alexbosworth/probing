const half = BigInt(2);

/** Determine the next amount to ask an invoice for

  {
    [accepted]: <Largest Accepted Amount Millitokens String>
    min_mtokens: <Minimum Single Payment Millitokens String>
    rejected: <Smallest Turned Down Amount Millitokens String>
  }

  @returns
  {
    [mtokens]: <Next Amount To Ask An Invoice For Millitokens String>
  }
*/
module.exports = args => {
  const ceiling = BigInt(args.rejected);
  const floor = BigInt(args.accepted || Number());
  const min = BigInt(args.min_mtokens);

  // Exit early when the search is within a minimum payment of the limit
  if (ceiling - floor <= min) {
    return {};
  }

  const mid = floor + (ceiling - floor) / half;

  // Never ask for less than a minimum payment
  return {mtokens: (mid < min ? min : mid).toString()};
};
