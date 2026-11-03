/** Determine if an invoice is for the target destination

  {
    invoice: {
      destination: <Destination Public Key Hex String>
    }
    target: {
      destination: <Target Destination Public Key Hex String>
    }
  }

  @returns
  {
    is_for_target: <Invoice Points At The Target Bool>
  }
*/
module.exports = ({invoice, target}) => {
  return {is_for_target: invoice.destination === target.destination};
};
