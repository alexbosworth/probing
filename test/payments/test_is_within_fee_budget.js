const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/is_within_fee_budget');

const makeArgs = overrides => {
  const args = {
    fee_mtokens: '50000',
    fees: '0',
    max_fee_rate: 500,
    mtokens: '100000000',
    paid: '0',
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {is_within_budget: true};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'A fee at the fee rate is within budget',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fee_mtokens: '50001'}),
    description: 'A fee above the fee rate is not within budget',
    expected: makeExpected({is_within_budget: false}),
  },
  {
    args: makeArgs({fee_mtokens: '90000', fees: '10000', paid: '100000000'}),
    description: 'Slack from earlier payments covers a pricier payment',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fee_mtokens: '90001', fees: '10000', paid: '100000000'}),
    description: 'A payment beyond the unspent fee budget is over budget',
    expected: makeExpected({is_within_budget: false}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
