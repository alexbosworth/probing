const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/is_invoice_expiring');

const now = '2026-01-01T00:00:00.000Z';

// The invoice expires right at the margin, ten seconds after now
const makeArgs = overrides => {
  const args = {now, expires_at: '2026-01-01T00:00:10.000Z'};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {is_expiring: true};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({expires_at: '2025-12-31T23:59:59.000Z'}),
    description: 'An expired invoice expires too soon to pay',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({expires_at: '2026-01-01T00:00:09.999Z'}),
    description: 'An invoice expiring within the margin expires too soon',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({}),
    description: 'An invoice expiring at the margin expires too soon',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({expires_at: '2026-01-01T00:00:10.001Z'}),
    description: 'An invoice expiring after the margin can be paid',
    expected: makeExpected({is_expiring: false}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
