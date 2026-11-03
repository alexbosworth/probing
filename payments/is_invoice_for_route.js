/** Determine if an unpaid invoice can be paid over a route

  An invoice that fits the route but has expired is marked as expired

  {
    hops: [{
      public_key: <Forward Edge Public Key Hex String>
    }]
    [invoice]: {
      destination: <Destination Public Key Hex String>
      expires_at: <Invoice Expires At ISO 8601 Date String>
      mtokens: <Invoice Amount Millitokens String>
    }
    mtokens: <Maximum Amount The Route Can Carry Millitokens String>
    now: <Current Time ISO 8601 Date String>
  }

  @returns
  {
    is_expired: <Invoice Fits The Route But Has Expired Bool>
    is_for_route: <Invoice Can Be Paid Over The Route Bool>
  }
*/
module.exports = ({hops, invoice, mtokens, now}) => {
  const [finalHop] = hops.slice().reverse();

  // Exit early when there is no unpaid invoice
  if (!invoice) {
    return {is_expired: false, is_for_route: false};
  }

  // Exit early when the route doesn't end at the invoice destination
  if (finalHop.public_key !== invoice.destination) {
    return {is_expired: false, is_for_route: false};
  }

  // Exit early when the route can't carry the invoice amount
  if (BigInt(invoice.mtokens) > BigInt(mtokens)) {
    return {is_expired: false, is_for_route: false};
  }

  // Exit early when the invoice is expired, which is all that stops it
  if (invoice.expires_at <= now) {
    return {is_expired: true, is_for_route: false};
  }

  return {is_expired: false, is_for_route: true};
};
