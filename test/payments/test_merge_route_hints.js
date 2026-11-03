const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const method = require('./../../payments/merge_route_hints');

const anchor = {public_key: '02'.repeat(33)};
const hintFor = channel => [anchor, {channel, public_key: 'b'}];

// A new hint for a channel arrives when no hints are known yet
const makeArgs = overrides => {
  const args = {hints: [], routes: [hintFor('0x0x1')]};

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {hints: [hintFor('0x0x1')]};

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({routes: []}),
    description: 'No hints are merged into no hints',
    expected: makeExpected({hints: []}),
  },
  {
    args: makeArgs({}),
    description: 'New hints are added',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({hints: [hintFor('0x0x1')], routes: [hintFor('0x0x2')]}),
    description: 'Known hints for other channels are kept after new hints',
    expected: makeExpected({hints: [hintFor('0x0x2'), hintFor('0x0x1')]}),
  },
  {
    args: makeArgs({
      hints: [[anchor, {channel: '0x0x1', fee_rate: 1, public_key: 'b'}]],
    }),
    description: 'A new hint for a channel replaces a known hint for it',
    expected: makeExpected({}),
  },
  {
    args: makeArgs({
      routes: [[
        {public_key: 'a'},
        {channel: '0x0x1', public_key: 'b'},
        {channel: '0x0x2', public_key: 'c'},
      ]],
    }),
    description: 'A multi-hop hint is kept as a hint per channel',
    expected: makeExpected({
      hints: [
        [{public_key: 'a'}, {channel: '0x0x1', public_key: 'b'}],
        [{public_key: 'b'}, {channel: '0x0x2', public_key: 'c'}],
      ],
    }),
  },
  {
    args: makeArgs({
      hints: [[
        {public_key: 'a'},
        {channel: '0x0x1', fee_rate: 1, public_key: 'b'},
        {channel: '0x0x2', fee_rate: 1, public_key: 'c'},
      ]],
      routes: [[
        {public_key: 'b'},
        {channel: '0x0x2', fee_rate: 2, public_key: 'c'},
      ]],
    }),
    description: 'Updating one channel of a multi-hop hint keeps the others',
    expected: makeExpected({
      hints: [
        [{public_key: 'b'}, {channel: '0x0x2', fee_rate: 2, public_key: 'c'}],
        [{public_key: 'a'}, {channel: '0x0x1', fee_rate: 1, public_key: 'b'}],
      ],
    }),
  },
  {
    args: makeArgs({hints: [hintFor('0x0x1')], routes: [[{public_key: 'a'}]]}),
    description: 'A hint without a channel adds nothing',
    expected: makeExpected({}),
  },
];

tests.forEach(({args, description, expected}) => {
  return test(description, (t, end) => {
    strictSame(method(args), expected, 'Got expected hints');

    return end();
  });
});
