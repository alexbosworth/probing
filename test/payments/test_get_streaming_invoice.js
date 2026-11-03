const {rejects} = require('node:assert').strict;
const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const {makePaymentRequest} = require('./../fixtures');
const method = require('./../../payments/get_streaming_invoice');

const expiresAt = '2100-01-01T00:00:00.000Z';
const id = n => Buffer.alloc(32, n).toString('hex');
const payment = '03'.repeat(32);
const tooHigh = {is_amount_too_high: true};

const {destination} = makePaymentRequest({});

// Requests for set responses have the payment hash of a default request
const requestFor = mtokens => makePaymentRequest({mtokens, payment}).request;

// Make a function that waits for invoices from a destination that turns down
// amounts above a max, along with the amounts that invoices are asked for
const makeWaitForInvoice = ({err, max, responses}) => {
  const asked = [];

  const waitForInvoice = ({mtokens}, cbk) => {
    asked.push(mtokens);

    // Exit early when there is a specific response for this amount
    if (!!responses && !!responses[asked.length - [mtokens].length]) {
      return cbk(null, {res: responses[asked.length - [mtokens].length]});
    }

    // Exit early when there is an error getting an invoice
    if (!!err) {
      return cbk(null, {err});
    }

    // Exit early when the amount is turned down
    if (!!max && BigInt(mtokens) > BigInt(max)) {
      return cbk(null, {res: tooHigh});
    }

    const {request} = makePaymentRequest({
      mtokens,
      payment,
      id: id(asked.length),
    });

    return cbk(null, {res: {request}});
  };

  return {asked, waitForInvoice};
};

// Make arguments with invoices for every amount that they are asked for
const makeArgs = overrides => {
  const args = {
    ...makeWaitForInvoice({}),
    min_mtokens: '100000000',
    mtokens: '250000000',
    paid: [],
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

// Make an invoice as derived from the request given for the first amount
const makeInvoice = overrides => {
  const invoice = {
    destination,
    payment,
    cltv_delta: 40,
    expires_at: expiresAt,
    features: [
      {bit: 8, is_required: true, type: 'tlv_onion'},
      {bit: 14, is_required: true, type: 'payment_identifier'},
      {bit: 17, is_required: false, type: 'multipath_payments_v0'},
    ],
    id: id(1),
    mtokens: '250000000',
    routes: undefined,
  };

  Object.keys(overrides).forEach(k => invoice[k] = overrides[k]);

  return invoice;
};

const makeExpected = overrides => {
  const expected = {
    asked: ['250000000'],
    invoice: makeInvoice({}),
    limit: undefined,
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'An amount that is accepted is invoiced',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      ...makeWaitForInvoice({max: '150000000'}),
      mtokens: '500000000',
    }),
    description: 'A turned down amount is searched below to find the limit',
    expected: makeExpected({
      asked: ['500000000', '250000000', '125000000', '187500000'],
      invoice: makeInvoice({id: id(3), mtokens: '125000000'}),
      limit: '125000000',
    }),
  },
  {
    args: makeArgs({
      ...makeWaitForInvoice({max: '200000000'}),
      mtokens: '300001500',
    }),
    description: 'Amounts are asked for in whole tokens',
    expected: makeExpected({
      asked: ['300001000', '150000000', '225000000'],
      invoice: makeInvoice({id: id(2), mtokens: '150000000'}),
      limit: '150000000',
    }),
  },
  {
    args: makeArgs({
      ...makeWaitForInvoice({
        responses: [
          tooHigh,
          {request: requestFor('200000000')},
          {request: requestFor('150000000')},
          tooHigh,
        ],
      }),
      mtokens: '500000000',
    }),
    description: 'The largest invoice that was made is the one used',
    expected: makeExpected({
      asked: ['500000000', '250000000', '375000000', '437500000'],
      invoice: makeInvoice({
        id: makePaymentRequest({}).id,
        mtokens: '200000000',
      }),
      limit: '375000000',
    }),
  },
  {
    args: makeArgs(makeWaitForInvoice({max: '1'})),
    description: 'Not even a minimum payment being accepted is an error',
    error: [503, 'NoInvoiceFound'],
  },
  {
    args: makeArgs(makeWaitForInvoice({err: 'err'})),
    description: 'An error getting an invoice is passed back',
    error: [503, 'WaitingForInvoiceErr', {err: 'err'}],
  },
  {
    args: makeArgs(makeWaitForInvoice({responses: [{request: 'request'}]})),
    description: 'An invoice that cannot be paid is an error',
    error: [503, 'InvalidInvoice', {
      reason: 'FailedToParsePaymentRequestInInvoice',
    }],
  },
  {
    args: makeArgs(makeWaitForInvoice({
      responses: [{request: requestFor('300000000')}],
    })),
    description: 'An invoice for more than was asked is an error',
    error: [503, 'UnexpectedInvoiceAmount'],
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, async () => {
    if (!!error) {
      await rejects(method(args), error, 'Got expected error');
    } else {
      const res = await method(args);

      // The amounts that invoices were asked for are checked with the result
      strictSame({...res, asked: args.asked}, expected, 'Got expected result');
    }

    return;
  });
});
