const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');
const {throws} = require('node:assert').strict;

const method = require('./../../payments/hops_for_route');

const makeArgs = overrides => {
  const args = {
    route: {
      hops: [
        {channel: '0x0x1', fee: 1, public_key: 'a'},
        {channel: '0x0x2', fee: 2, public_key: 'b'},
      ],
    },
  };

  Object.keys(overrides).forEach(k => args[k] = overrides[k]);

  return args;
};

const makeExpected = overrides => {
  const expected = {
    hops: [
      {channel: '0x0x1', public_key: 'a'},
      {channel: '0x0x2', public_key: 'b'},
    ],
  };

  Object.keys(overrides).forEach(k => expected[k] = overrides[k]);

  return expected;
};

const tests = [
  {
    args: makeArgs({route: undefined}),
    description: 'A route with hops is required',
    error: 'ExpectedArrayOfHopsInRoute',
  },
  {
    args: makeArgs({route: {hops: []}}),
    description: 'A route with at least one hop is required',
    error: 'ExpectedArrayOfHopsInRoute',
  },
  {
    args: makeArgs({route: {hops: [{public_key: 'a'}]}}),
    description: 'Hops require channels',
    error: 'ExpectedChannelInRouteHops',
  },
  {
    args: makeArgs({route: {hops: [{channel: '0x0x1'}]}}),
    description: 'Hops require public keys',
    error: 'ExpectedPublicKeyInRouteHops',
  },
  {
    args: makeArgs({
      route: {hops: [{channel: '0x0x1', path_key: '00', public_key: 'a'}]},
    }),
    description: 'Routes into blinded paths are not supported',
    error: 'BlindedPathsNotSupported',
  },
  {
    args: makeArgs({
      route: {
        hops: [{channel: '0x0x1', encrypted_data: '00', public_key: 'a'}],
      },
    }),
    description: 'Routes with blinded hops are not supported',
    error: 'BlindedPathsNotSupported',
  },
  {
    args: makeArgs({}),
    description: 'Hops are derived from the route',
    expected: makeExpected({}),
  },
];

tests.forEach(({args, description, error, expected}) => {
  return test(description, (t, end) => {
    if (!!error) {
      throws(() => method(args), new Error(error), 'Got expected error');
    } else {
      strictSame(method(args), expected, 'Got expected result');
    }

    return end();
  });
});
