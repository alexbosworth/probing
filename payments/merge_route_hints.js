/** Merge the route hints of an invoice into the route hints known so far

  The newest known hint for a channel is kept

  {
    hints: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
    routes: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }

  @returns
  {
    hints: [[{
      [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <CLTV Blocks Delta Number>
      [fee_rate]: <Fee Rate In Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }
*/
module.exports = ({hints, routes}) => {
  // A hint route split into a route per channel, from the node it leaves
  const perChannel = route => {
    const [, ...hops] = route;

    return hops.map((hop, i) => [{public_key: route[i].public_key}, hop]);
  };

  const latest = routes.flatMap(perChannel);

  // Known channels are kept unless a new hint has a newer policy for them
  const known = hints.flatMap(perChannel).filter(([, hop]) => {
    return !latest.some(([, n]) => n.channel === hop.channel);
  });

  return {hints: latest.concat(known)};
};
