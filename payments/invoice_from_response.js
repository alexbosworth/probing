const {parsePaymentRequest} = require('ln-service');

/** Derive an invoice from the response to a request for an invoice

  Only BOLT 11 payment requests without blinded paths are supported for now

  {
    mtokens: <Requested Amount Millitokens String>
    paid: [<Already Paid Payment Hash Hex String>]
    response: {
      [request]: <BOLT 11 Payment Request String>
    }
  }

  @throws
  <Error>

  @returns
  {
    cltv_delta: <Final CLTV Delta Number>
    destination: <Destination Public Key Hex String>
    expires_at: <Invoice Expires At ISO 8601 Date String>
    features: [{
      bit: <Feature Bit Number>
    }]
    id: <Payment Hash Hex String>
    mtokens: <Invoice Amount Millitokens String>
    payment: <Payment Identifier Hex String>
    [routes]: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }
*/
module.exports = ({mtokens, paid, response}) => {
  if (!response) {
    throw new Error('ExpectedResponseToRequestForInvoice');
  }

  // Blinded paths are not supported yet, including BOLT 12 invoices
  if (!!response.paths) {
    throw new Error('BlindedPathsNotSupported');
  }

  if (!response.request) {
    throw new Error('ExpectedPaymentRequestInResponseToRequestForInvoice');
  }

  const details = (() => {
    try {
      return parsePaymentRequest({request: response.request});
    } catch (err) {
      throw new Error('FailedToParsePaymentRequestInInvoice');
    }
  })();

  // A payment request with blinded paths cannot be paid yet
  if (!!details.paths) {
    throw new Error('BlindedPathsNotSupported');
  }

  if (!Number(details.mtokens)) {
    throw new Error('ExpectedAmountInPaymentRequest');
  }

  if (!details.payment) {
    throw new Error('ExpectedPaymentIdentifierInPaymentRequest');
  }

  if (!!details.is_expired) {
    throw new Error('ExpectedUnexpiredPaymentRequest');
  }

  if (paid.includes(details.id)) {
    throw new Error('ExpectedUnpaidPaymentHashInPaymentRequest');
  }

  // An invoice may be for less than was asked, but never for more
  if (BigInt(details.mtokens) > BigInt(mtokens)) {
    throw new Error('UnexpectedInvoiceAmount');
  }

  return {
    cltv_delta: details.cltv_delta,
    destination: details.destination,
    expires_at: details.expires_at,
    features: details.features,
    id: details.id,
    mtokens: details.mtokens,
    payment: details.payment,
    routes: details.routes,
  };
};
