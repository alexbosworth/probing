const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/is_invoice_for_target');

const makeArgs = overrides => {
  const args = {invoice: {destination: 'a'}, target: {destination: 'a'}};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {is_for_target: true};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'An invoice to the target destination is for the target',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({invoice: {destination: 'b'}}),
    description: 'An invoice to another destination is not for the target',
    expected: makeExpected({is_for_target: false}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
