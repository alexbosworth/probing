const strictSame = require('node:assert').strict.deepStrictEqual;
const test = require('node:test');

const asyncRetry = require('async/retry');
const {getChannel} = require('ln-service');
const {setupChannel} = require('ln-docker-daemons');
const {spawnLightningCluster} = require('ln-docker-daemons');

const {isRoutePayable} = require('./../../routing');

const bigCapacity = 1e6;
const bigTokens = 5e5;
const cltv = 40;
const interval = 100;
const smallCapacity = 1e5;
const smallTokens = 1e4;
const times = 1000;

// Probing a route should go out through the first hop channel of the route
test('Is route payable', async () => {
  const {kill, nodes} = await spawnLightningCluster({size: 2});

  const [{generate, lnd}, target] = nodes;

  try {
    // Open a small channel and then a big channel to the same peer
    const small = await setupChannel({
      generate,
      lnd,
      capacity: smallCapacity,
      to: target,
    });

    await setupChannel({generate, lnd, capacity: bigCapacity, to: target});

    // Wait for both policies of the small channel to be known
    const channel = await asyncRetry({interval, times}, async () => {
      const {capacity, id, policies} = await getChannel({lnd, id: small.id});

      if (!!policies.find(n => n.cltv_delta === undefined)) {
        throw new Error('ExpectedBothChannelPolicies');
      }

      return {capacity, id, policies, destination: target.id};
    });

    // An amount that fits in the small channel is payable out of it
    const payable = await isRoutePayable({
      cltv,
      lnd,
      channels: [channel],
      tokens: smallTokens,
    });

    strictSame(payable.is_payable, true, 'Small amount is payable');

    const [firstHop] = payable.route.hops;

    strictSame(firstHop.channel, small.id, 'Probe went out the small channel');

    // An amount that only the big channel could carry is not payable
    const tooBig = await isRoutePayable({
      cltv,
      lnd,
      channels: [channel],
      tokens: bigTokens,
    });

    strictSame(tooBig.is_payable, false, 'Big amount is not payable');
  } finally {
    await kill({});
  }
});
