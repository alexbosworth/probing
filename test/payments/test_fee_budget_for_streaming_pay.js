const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/fee_budget_for_streaming_pay');

const makeArgs = overrides => {
  const args = {
    fees: '0',
    max_fee_rate: 500,
    min_mtokens: '100000000',
    paid: '0',
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {max_fee_mtokens: '50000'};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'Nothing paid yet allows the fee rate on a minimum payment',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fees: '10000', paid: '200000000'}),
    description: 'Cheap earlier payments leave fee budget for the next one',
    expected: makeExpected({max_fee_mtokens: '140000'}),
  },
  {
    args: makeArgs({fees: '100000', paid: '200000000'}),
    description: 'Fees paid at the fee rate leave no fee budget unspent',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fees: '200000', paid: '200000000'}),
    description: 'Slack never goes negative',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({max_fee_rate: 0, paid: '1'}),
    description: 'A zero fee rate allows no fees',
    expected: makeExpected({max_fee_mtokens: '0'}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
