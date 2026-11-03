const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/is_invoice_for_route');

const makeArgs = overrides => {
  const args = {
    hops: [{public_key: 'a'}, {public_key: 'b'}],
    invoice: {
      destination: 'b',
      expires_at: '2100-01-01T00:00:00.000Z',
      mtokens: '100000000',
    },
    mtokens: '100000000',
    now: '2026-01-01T00:00:00.000Z',
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {is_expired: false, is_for_route: true};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'An invoice to the end of the route that fits is for it',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({invoice: undefined}),
    description: 'No unpaid invoice is not for the route',
    expected: makeExpected({is_for_route: false}),
  },
  {
    args: makeArgs({hops: [{public_key: 'a'}]}),
    description: 'An invoice to another node is not for the route',
    expected: makeExpected({is_for_route: false}),
  },
  {
    args: makeArgs({mtokens: '99999999'}),
    description: 'An invoice for more than the route carries is not for it',
    expected: makeExpected({is_for_route: false}),
  },
  {
    args: makeArgs({now: '2100-01-01T00:00:00.000Z'}),
    description: 'An expired invoice is not for the route',
    expected: makeExpected({is_expired: true, is_for_route: false}),
  },
  {
    args: makeArgs({mtokens: '99999999', now: '2100-01-01T00:00:00.000Z'}),
    description: 'An expired invoice that is too big is not only expired',
    expected: makeExpected({is_for_route: false}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
