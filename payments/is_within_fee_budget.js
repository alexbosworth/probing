const rateDenominator = BigInt(1e6);

/** Determine if paying a fee for an amount stays within the fee budget

  {
    fee_mtokens: <Route Fee Millitokens String>
    fees: <Fees Paid So Far Millitokens String>
    max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
    mtokens: <Amount To Pay Millitokens String>
    paid: <Paid So Far Millitokens String>
  }

  @returns
  {
    is_within_budget: <Fee Is Within The Fee Budget Bool>
  }
*/
module.exports = args => {
  const paying = BigInt(args.paid) + BigInt(args.mtokens);
  const rate = BigInt(args.max_fee_rate);

  const allowed = paying * rate / rateDenominator;

  const spending = BigInt(args.fees) + BigInt(args.fee_mtokens);

  return {is_within_budget: spending <= allowed};
};
