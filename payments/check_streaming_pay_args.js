const defaultMinShardMtokens = '100000000';
const {isInteger} = Number;
const isMtokens = n => typeof n === 'string' && /^\d+$/.test(n);
const isWholeTokens = n => !(BigInt(n) % BigInt(1e3)) && !!BigInt(n);

/** Check arguments to stream a payment

  {
    lnd: <Authenticated LND API Object>
    max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
    [max_shard_mtokens]: <Maximum Single Payment Millitokens String>
    [min_shard_mtokens]: <Minimum Single Payment Millitokens String>
    mtokens: <Maximum Total Millitokens To Pay String>
  }

  @throws
  <Error Array>

  @returns
  {
    min_mtokens: <Minimum Single Payment Millitokens String>
  }
*/
module.exports = args => {
  if (!args.lnd) {
    throw [400, 'ExpectedAuthenticatedLndToSubscribeToStreamingPay'];
  }

  if (!isInteger(args.max_fee_rate) || args.max_fee_rate < Number()) {
    throw [400, 'ExpectedMaxFeeRateToSubscribeToStreamingPay'];
  }

  const minShard = args.min_shard_mtokens;

  if (minShard !== undefined && !isMtokens(minShard)) {
    throw [400, 'ExpectedValidMinShardMtokensToSubscribeToStreamingPay'];
  }

  if (minShard !== undefined && !isWholeTokens(minShard)) {
    throw [400, 'ExpectedWholeTokensMinShardMtokensToSubscribeToStreamingPay'];
  }

  if (!isMtokens(args.mtokens)) {
    throw [400, 'ExpectedMtokensToPayToSubscribeToStreamingPay'];
  }

  const min = minShard || defaultMinShardMtokens;

  if (BigInt(args.mtokens) < BigInt(min)) {
    throw [400, 'ExpectedMtokensAtLeastMinShardToSubscribeToStreamingPay'];
  }

  const maxShard = args.max_shard_mtokens;

  if (maxShard !== undefined && !isMtokens(maxShard)) {
    throw [400, 'ExpectedValidMaxShardMtokensToSubscribeToStreamingPay'];
  }

  if (maxShard !== undefined && BigInt(maxShard) < BigInt(min)) {
    throw [400, 'ExpectedMaxShardAtLeastMinShardToSubscribeToStreamingPay'];
  }

  return {min_mtokens: min};
};
