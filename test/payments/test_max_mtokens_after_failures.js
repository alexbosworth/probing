const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/max_mtokens_after_failures');

// No payment has failed or settled yet
const makeArgs = overrides => {
  const args = {min_mtokens: '100000000'};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

// Without a failed payment there is no most to pay
const makeExpected = overrides => {
  const expected = {};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'With no failed payment there is no limit',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({failed: '1000000000'}),
    description: 'A failed payment with nothing settled halves the amount',
    expected: makeExpected({mtokens: '500000000'}),
  },
  {
    args: makeArgs({failed: '1000000000', settled: '500000000'}),
    description: 'The search continues between settled and failed amounts',
    expected: makeExpected({mtokens: '750000000'}),
  },
  {
    args: makeArgs({failed: '600000000', settled: '500000000'}),
    description: 'A finished search uses the amount known to settle',
    expected: makeExpected({mtokens: '500000000'}),
  },
  {
    args: makeArgs({failed: '500000000', settled: '900000000'}),
    description: 'A settled amount above a failed amount is proved wrong',
    expected: makeExpected({mtokens: '250000000'}),
  },
  {
    args: makeArgs({failed: '150000000'}),
    description: 'The search never goes below a minimum payment',
    expected: makeExpected({mtokens: '100000000'}),
  },
  {
    args: makeArgs({failed: '100000000'}),
    description: 'A failed minimum payment goes back to the minimum',
    expected: makeExpected({mtokens: '100000000'}),
  },
  {
    args: makeArgs({failed: '100000000', settled: '100000000'}),
    description: 'A minimum that settled and then failed is tried again',
    expected: makeExpected({mtokens: '100000000'}),
  },
  {
    args: makeArgs({failed: '120000000', settled: '50000000'}),
    description: 'A settled amount below the minimum is not used',
    expected: makeExpected({mtokens: '100000000'}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
