const defaultId = '02'.repeat(32);
const failedReason = 'FAILURE_REASON_NO_ROUTE';
const invalidReason = 'FAILURE_REASON_INCORRECT_PAYMENT_DETAILS';
const noReason = 'FAILURE_REASON_NONE';
const preimage = '01'.repeat(32);
const pubKeyX = [
  '1b84c5567b126440995d3ed5aaba0565d71e18',
  '34604819ff9c17f5e9d5dd078f',
].join(String());
const tokensFromMtokens = n => (BigInt(n) / BigInt(1e3)).toString();

/** Make an RPC payment status message as sent by trackPaymentV2 for tests

  {
    [fee_msat]: <Fee Millitokens String>
    [id]: <Payment Hash Hex String>
    [is_invalid_payment]: <Failed Due To Rejection At Destination Bool>
    status: <Payment Status String>
    [value_msat]: <Value Millitokens String>
  }

  @returns
  <RPC Payment Object>
*/
module.exports = args => {
  const fee = args.fee_msat || '0';
  const value = args.value_msat || '100000000';

  const isInvalid = !!args.is_invalid_payment;
  const pubKey = `03${pubKeyX}`;

  const failureReason = isInvalid ? invalidReason : failedReason;

  return {
    creation_date: '1',
    creation_time_ns: '1000000000',
    failure_reason: args.status === 'FAILED' ? failureReason : noReason,
    fee_msat: fee,
    fee_sat: tokensFromMtokens(fee),
    htlcs: [{
      attempt_id: '1',
      attempt_time_ns: '1000000000',
      failure: null,
      preimage: Buffer.alloc(Number()),
      resolve_time_ns: args.status === 'IN_FLIGHT' ? '0' : '2000000000',
      route: {
        hops: [{
          amt_to_forward: tokensFromMtokens(value),
          amt_to_forward_msat: value,
          chan_capacity: '1',
          chan_id: '1',
          custom_records: {},
          expiry: 145,
          fee: tokensFromMtokens(fee),
          fee_msat: fee,
          mpp_record: null,
          pub_key: pubKey,
          tlv_payload: true,
        }],
        total_amt: tokensFromMtokens((BigInt(value) + BigInt(fee)).toString()),
        total_amt_msat: (BigInt(value) + BigInt(fee)).toString(),
        total_fees: tokensFromMtokens(fee),
        total_fees_msat: fee,
        total_time_lock: 145,
      },
      status: args.status,
    }],
    path: [pubKey],
    payment_hash: args.id || defaultId,
    payment_index: '1',
    payment_preimage: args.status === 'SUCCEEDED' ? preimage : String(),
    payment_request: String(),
    status: args.status,
    value: tokensFromMtokens(value),
    value_msat: value,
    value_sat: tokensFromMtokens(value),
  };
};
