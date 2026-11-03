const {isArray} = Array;

/** Derive the hops to probe from a route a listener found

  Routes into blinded paths are not supported yet

  {
    route: {
      hops: [{
        channel: <Standard Format Channel Id String>
        [encrypted_data]: <Blinded Path Encrypted Data Hex String>
        [path_key]: <Blinded Path Key Hex String>
        public_key: <Public Key Hex String>
      }]
    }
  }

  @throws
  <Error>

  @returns
  {
    hops: [{
      channel: <Standard Format Channel Id String>
      public_key: <Forward Edge Public Key Hex String>
    }]
  }
*/
module.exports = ({route}) => {
  if (!route || !isArray(route.hops) || !route.hops.length) {
    throw new Error('ExpectedArrayOfHopsInRoute');
  }

  if (!!route.hops.find(n => !n || !n.channel)) {
    throw new Error('ExpectedChannelInRouteHops');
  }

  if (!!route.hops.find(n => !n.public_key)) {
    throw new Error('ExpectedPublicKeyInRouteHops');
  }

  // A route that goes into a blinded path cannot be probed or paid yet
  if (!!route.hops.find(n => !!n.encrypted_data || !!n.path_key)) {
    throw new Error('BlindedPathsNotSupported');
  }

  const hops = route.hops.map(hop => ({
    channel: hop.channel,
    public_key: hop.public_key,
  }));

  return {hops};
};
