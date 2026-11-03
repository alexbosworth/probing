const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/next_invoice_mtokens');

// A minimum payment was turned down, which leaves nothing to search
const makeArgs = overrides => {
  const args = {min_mtokens: '100000000', rejected: '100000000'};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

// When the search is over there is no amount left to ask for
const makeExpected = overrides => {
  const expected = {};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({rejected: '1000000000'}),
    description: 'With nothing accepted the search starts at the midpoint',
    expected: makeExpected({mtokens: '500000000'}),
  },
  {
    args: makeArgs({accepted: '500000000', rejected: '1000000000'}),
    description: 'The search continues between accepted and rejected',
    expected: makeExpected({mtokens: '750000000'}),
  },
  {
    args: makeArgs({accepted: '687500000', rejected: '750000000'}),
    description: 'The search ends within a minimum payment of the limit',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({rejected: '150000000'}),
    description: 'The search never asks for less than a minimum payment',
    expected: makeExpected({mtokens: '100000000'}),
  },
  {
    args: makeArgs({}),
    description: 'A rejected minimum payment ends the search',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({rejected: '50000000'}),
    description: 'A rejected amount below the minimum ends the search',
    expected: makeExpected({}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
