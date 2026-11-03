const isWithinFeeBudget = require('./is_within_fee_budget');

const noMtokens = '0';
const rateDenominator = BigInt(1e6);

/** Cap an amount to send over a route by the fee budget

  Base fees are counted, and amounts known to fit are not trimmed

  {
    fee_mtokens: <Route Fee At The Measured Amount Millitokens String>
    fees: <Fees Paid So Far Millitokens String>
    hops_count: <Route Hops Count Number>
    max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
    [min_fee_mtokens]: <Route Fee At The Minimum Payment Millitokens String>
    min_mtokens: <Minimum Payment Millitokens String>
    mtokens: <Route Measured Amount Millitokens String>
    paid: <Paid So Far Millitokens String>
  }

  @returns
  {
    mtokens: <Maximum Amount Within The Fee Budget Millitokens String>
  }
*/
module.exports = args => {
  const amount = BigInt(args.mtokens);
  const maxRate = BigInt(args.max_fee_rate);
  const minimum = BigInt(args.min_mtokens);
  const reserve = BigInt(args.hops_count) * rateDenominator;

  // Exit early when there is no amount to measure a fee rate on
  if (!amount) {
    return {mtokens: noMtokens};
  }

  const measured = isWithinFeeBudget({
    fee_mtokens: args.fee_mtokens,
    fees: args.fees,
    max_fee_rate: args.max_fee_rate,
    mtokens: args.mtokens,
    paid: args.paid,
  });

  // Exit early when the exact fee at the measured amount fits the budget
  if (measured.is_within_budget) {
    return {mtokens: args.mtokens};
  }

  // What the max fee rate allows on what was paid, scaled by the denominator
  const allowed = BigInt(args.paid) * maxRate;

  // The unspent fee budget, less a millitoken per hop held back for rounding
  const spendable = allowed - BigInt(args.fees) * rateDenominator - reserve;

  // The fee beyond what the max fee rate allows, scaled by the denominator
  const excess = BigInt(args.fee_mtokens) * rateDenominator - amount * maxRate;

  // Exit early when there is no lower fee to tell a base fee from a rate
  if (args.min_fee_mtokens === undefined || minimum >= amount) {
    // Exit early when the reserve leaves nothing to spend
    if (spendable <= BigInt(Number())) {
      return {mtokens: noMtokens};
    }

    // Without a lower fee, the fee is taken to scale with the amount
    return {mtokens: (spendable * amount / excess).toString()};
  }

  const lowest = isWithinFeeBudget({
    fee_mtokens: args.min_fee_mtokens,
    fees: args.fees,
    max_fee_rate: args.max_fee_rate,
    mtokens: args.min_mtokens,
    paid: args.paid,
  });

  // Exit early when not even a minimum payment fits the budget
  if (!lowest.is_within_budget) {
    return {mtokens: noMtokens};
  }

  const minFee = BigInt(args.min_fee_mtokens) * rateDenominator;

  // The excess at the minimum, where a base fee weighs the most
  const minExcess = minFee - minimum * maxRate;

  // The excess grows in a line from the minimum up to the measured amount
  const rise = excess - minExcess;

  // The most above the minimum where the excess stays within what is spendable
  const above = (spendable - minExcess) * (amount - minimum) / rise;

  // Exit early when only the minimum, which is known to fit, is left
  if (above <= BigInt(Number())) {
    return {mtokens: args.min_mtokens};
  }

  return {mtokens: (minimum + above).toString()};
};
