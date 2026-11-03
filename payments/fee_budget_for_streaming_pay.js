const rateDenominator = BigInt(1e6);

/** Derive the fee budget for the next streaming payment

  {
    fees: <Fees Paid So Far Millitokens String>
    max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
    min_mtokens: <Minimum Single Payment Millitokens String>
    paid: <Paid So Far Millitokens String>
  }

  @returns
  {
    max_fee_mtokens: <Maximum Fee For Minimum Payment Millitokens String>
  }
*/
module.exports = args => {
  const fees = BigInt(args.fees);
  const rate = BigInt(args.max_fee_rate);

  const allowed = BigInt(args.paid) * rate / rateDenominator;
  const minFee = BigInt(args.min_mtokens) * rate / rateDenominator;

  // Past payments leave what they were allowed in fees but did not spend
  const unspent = allowed > fees ? allowed - fees : BigInt(Number());

  return {max_fee_mtokens: (unspent + minFee).toString()};
};
