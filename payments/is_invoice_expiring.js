const expiryMarginMs = 1000 * 10;
const {parse} = Date;

/** Determine if an invoice expires too soon to pay it

  An invoice that expires within a margin of time is treated as expired

  {
    expires_at: <Invoice Expires At ISO 8601 Date String>
    now: <Current Time ISO 8601 Date String>
  }

  @returns
  {
    is_expiring: <Invoice Expires Too Soon To Pay Bool>
  }
*/
module.exports = args => {
  const left = parse(args.expires_at) - parse(args.now);

  return {is_expiring: left <= expiryMarginMs};
};
