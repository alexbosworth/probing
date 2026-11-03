const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const {makePaymentRequest} = require('./../fixtures');
const method = require('./../../payments/invoice_from_response');

const expiresAt = '2100-01-01T00:00:00.000Z';
const id = '02'.repeat(32);
const payment = '03'.repeat(32);

const {destination} = makePaymentRequest({});

const makeArgs = overrides => {
  const args = {
    mtokens: '100000000',
    paid: [],
    response: {request: makePaymentRequest({payment}).request},
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {
    destination,
    id,
    payment,
    cltv_delta: 40,
    expires_at: expiresAt,
    features: [
      {bit: 8, is_required: true, type: 'tlv_onion'},
      {bit: 14, is_required: true, type: 'payment_identifier'},
      {bit: 17, is_required: false, type: 'multipath_payments_v0'},
    ],
    mtokens: '100000000',
    routes: undefined,
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({response: undefined}),
    description: 'A response is required',
    error: 'ExpectedResponseToRequestForInvoice',
  },
  {
    args: makeArgs({response: {id, paths: []}}),
    description: 'A response with blinded paths is not supported',
    error: 'BlindedPathsNotSupported',
  },
  {
    args: makeArgs({response: {}}),
    description: 'A payment request is required',
    error: 'ExpectedPaymentRequestInResponseToRequestForInvoice',
  },
  {
    args: makeArgs({response: {request: 'lnbc1'}}),
    description: 'A payment request that cannot be decoded is invalid',
    error: 'FailedToParsePaymentRequestInInvoice',
  },
  {
    args: makeArgs({
      response: {
        request: makePaymentRequest({
          paths: [{
            base_fee_mtokens: '1000',
            cltv_delta: 80,
            fee_rate: 100,
            hops: [{encrypted_data: '00', relay_key: destination}],
            key: destination,
            max_htlc_mtokens: '1000000000',
            min_htlc_mtokens: '1000',
          }],
        }).request,
      },
    }),
    description: 'A payment request with blinded paths is not supported',
    error: 'BlindedPathsNotSupported',
  },
  {
    args: makeArgs({
      response: {
        request: makePaymentRequest({payment, is_amountless: true}).request,
      },
    }),
    description: 'A payment request without an amount is invalid',
    error: 'ExpectedAmountInPaymentRequest',
  },
  {
    args: makeArgs({response: {request: makePaymentRequest({}).request}}),
    description: 'A payment request without a payment identifier is invalid',
    error: 'ExpectedPaymentIdentifierInPaymentRequest',
  },
  {
    args: makeArgs({
      response: {
        request: makePaymentRequest({
          payment,
          created_at: '2019-12-31T00:00:00.000Z',
          expires_at: '2020-01-01T00:00:00.000Z',
        }).request,
      },
    }),
    description: 'An expired payment request is invalid',
    error: 'ExpectedUnexpiredPaymentRequest',
  },
  {
    args: makeArgs({paid: [id]}),
    description: 'A payment request for a paid payment hash is invalid',
    error: 'ExpectedUnpaidPaymentHashInPaymentRequest',
  },
  {
    args: makeArgs({mtokens: '99999999'}),
    description: 'A payment request for more than asked is unexpected',
    error: 'UnexpectedInvoiceAmount',
  },
  {
    args: makeArgs({}),
    description: 'An invoice is derived from a payment request',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      mtokens: '200000000',
      response: {
        request: makePaymentRequest({
          payment,
          routes: [[
            {public_key: makePaymentRequest({key: 1}).destination},
            {
              base_fee_mtokens: '1',
              channel: '0x0x1',
              cltv_delta: 40,
              fee_rate: 1,
              public_key: destination,
            },
          ]],
        }).request,
      },
    }),
    description: 'An invoice for less than asked with route hints is derived',
    expected: makeExpected({
      routes: [[
        {public_key: makePaymentRequest({key: 1}).destination},
        {
          base_fee_mtokens: '1',
          channel: '0x0x1',
          cltv_delta: 40,
          fee_rate: 1,
          public_key: destination,
        },
      ]],
    }),
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => method(args), new Error(error), 'Got expected error');
    } else {
      strictSame(method(args), expected, 'Got expected result');
    }

    return end();
  });
});
