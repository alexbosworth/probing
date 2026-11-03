const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/max_mtokens_for_route_fee');

// A one hop route whose fee is right at the max fee rate
const makeArgs = overrides => {
  const args = {
    fee_mtokens: '50000',
    fees: '0',
    hops_count: 1,
    max_fee_rate: 500,
    min_mtokens: '100000000',
    mtokens: '100000000',
    paid: '0',
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {mtokens: '100000000'};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({}),
    description: 'A route at the max fee rate is not capped',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fee_mtokens: '10000'}),
    description: 'A route below the max fee rate is not capped',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fee_mtokens: '100000'}),
    description: 'A pricier route with no fee budget left carries nothing',
    expected: makeExpected({mtokens: '0'}),
  },
  {
    args: makeArgs({fee_mtokens: '100000', hops_count: 2, paid: '4000'}),
    description: 'A pricier route with only the reserve left has no amount',
    expected: makeExpected({mtokens: '0'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '100000',
      min_mtokens: '50000000',
      paid: '50000000',
    }),
    description: 'A pricier route is capped at what the unspent budget covers',
    expected: makeExpected({mtokens: '49998000'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '100000',
      min_fee_mtokens: '100000',
      paid: '50000000',
    }),
    description: 'A fee only at the minimum is taken to scale with the amount',
    expected: makeExpected({mtokens: '49998000'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '200050',
      mtokens: '200000000',
      paid: '120000000',
    }),
    description: 'Without a fee at the minimum a base fee is not separated',
    expected: makeExpected({mtokens: '119938030'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '200050',
      min_fee_mtokens: '100050',
      mtokens: '200000000',
      paid: '120000000',
    }),
    description: 'A base fee is counted with a fee at the minimum',
    expected: makeExpected({mtokens: '119898000'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '160000',
      hops_count: 2,
      max_fee_rate: 501,
      min_fee_mtokens: '110000',
      mtokens: '150000000',
      paid: '150000000',
    }),
    description: 'A millitoken per hop is held back from the unspent budget',
    expected: makeExpected({mtokens: '130557114'}),
  },
  {
    args: makeArgs({
      fee_mtokens: '100000',
      hops_count: 2,
      min_fee_mtokens: '100000',
      paid: '100000000',
    }),
    description: 'A minimum payment whose fee fits exactly is not capped',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      fee_mtokens: '150000',
      hops_count: 2,
      min_fee_mtokens: '100000',
      mtokens: '150000000',
      paid: '100000000',
    }),
    description: 'The reserve never trims below a minimum that fits exactly',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      fee_mtokens: '300000',
      fees: '49100',
      max_fee_rate: 501,
      min_fee_mtokens: '200000',
      mtokens: '150000000',
      paid: '100000000',
    }),
    description: 'A route over the budget at the minimum has no amount',
    expected: makeExpected({mtokens: '0'}),
  },
  {
    args: makeArgs({fee_mtokens: '100000', paid: '200000000'}),
    description: 'A pricier route with ample unspent budget is not capped',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({fee_mtokens: '0', mtokens: '0'}),
    description: 'No amount means no fee rate to measure',
    expected: makeExpected({mtokens: '0'}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected result');

    return end();
  });
});
