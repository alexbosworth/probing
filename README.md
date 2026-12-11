# Probing

Utility methods to assist in probing Lightning Network destinations

# Methods

## getSyntheticOutIgnores

Get a synthetic ignore list to simulate an outbound restriction

    {
      [ignore]: [{
        from_public_key: <From Public Key Hex String>
        [to_public_key]: <To Public Key Hex String>
      }]
      lnd: <Authenticated LND API Object>
      out: [<Out Through Public Key Hex String>]
    }

    @returns via cbk or Promise
    {
      ignore: [{
        from_public_key: <From Public Key Hex String>
        to_public_key: <From Public Key Hex String>
      }]
    }

## subscribeToFindMaxPayable

Subscribe to a probe to find the max routable amount along a route

    {
      cltv: <Final CLTV Delta Number>
      [delay]: <Attempt Delay Milliseconds Number>
      hops: [{
        channel: <Standard Format Channel Id String>
        public_key: <Forward to Public Key With Hex String>
      }]
      lnd: <Authenticated LND API Object>
      max: <Max Attempt Tokens Number>
      [request]: <BOLT 11 Payment Request String>
      [routes]: [[{
        base_fee_mtokens: <Base Routing Fee In Millitokens Number>
        channel: <Standard Format Channel Id String>
        cltv_delta: <CLTV Blocks Delta Number>
        fee_rate: <Fee Rate In Millitokens Per Million Number>
        public_key: <Public Key Hex String>
      }]]
    }

    @returns
    <Find Max Payable EventEmitter Object>

    @event 'error'
    <Error Array>

    @event 'evaluating'
    {
      tokens: <Evaluating Tokens Number>
    }

    @event 'failure'
    {}

    @event 'success'
    {
      maximum: <Maximum Routeable Tokens Number>
    }

## subscribeToMultiPathPay

Subscribe to a payment over multiple paths

    {
      [cltv_delta]: <Final CLTV Delta Number>
      destination: <Destination Public Key Hex String>
      id: <Payment Hash Hex String>
      lnd: <Authenticated LND API Object>
      [lookup_timeout_ms]: <Wait For Payment Status Milliseconds Number>
      [max_attempts]: <Maximum Routing Failure Retries Number>
      max_fee: <Maximum Total Fee Tokens>
      [max_timeout]: <Maximum Payment Expiration Height Number>
      mtokens: <Total Millitokens to Send String>
      paths: [{
        channels: [<Standard Format Channel Id String>]
        fee: <Fee Amount Tokens>
        fee_mtokens: <Fee Amount Millitokens String>
        liquidity: <Liquidity Total Tokens>
        relays: [<Relaying Node Public Key Hex String>]
      }]
      payment: <Payment Identifier Hex String>
      [routes]: [[{
        [base_fee_mtokens]: <Base Fee Millitokens String>
        [channel]: <Standard Format Channel Id String>
        [cltv_delta]: <Final CLTV Expiration Blocks Delta Number>
        [fee_rate]: <Fee Rate Millitokens Per Million Number>
        public_key: <Forward Edge Public Key Hex String>
      }]]
    }

    @throws
    <Error Object>

    @returns
    <EventEmitter Object>

    @event 'error'
    <Error Array>

    @event 'failure'
    {}

    @event 'paid'
    {
      secret: <Payment Secret Preimage Hex String>
    }

    @event 'path_success'
    {
      fee: <Fee Paid Tokens Number>
      fee_mtokens: <Fee Paid Millitokens String>
      hops: [{
        channel: <Standard Format Channel Id String>
        fee_mtokens: <Hop Forward Fee Millitokens String>
        forward_mtokens: <Hop Forwarded Millitokens String>
        timeout: <Hop CLTV Expiry Block Height Number>
      }]
      id: <Payment Hash Hex String>
      is_confirmed: <Is Confirmed Bool>
      is_outgoing: <Is Outoing Bool>
      mtokens: <Total Millitokens Sent String>
      route: {
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        mtokens: <Total Millitokens To Pay String>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
      }
      safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
      safe_tokens: <Payment Tokens Rounded Up Number>
      secret: <Payment Secret Preimage Hex String>
      tokens: <Total Tokens Sent Number>
    }

    @event 'paying'
    {
      route: {
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        mtokens: <Total Millitokens To Pay String>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
      }
    }

    @event 'routing_failure'
    {
      [channel]: <Standard Format Channel Id String>
      [height]: <Failure Height Context Number>
      [index]: <Failure Hop Index Number>
      [mtokens]: <Failure Related Millitokens String>
      [policy]: {
        base_fee_mtokens: <Base Fee Millitokens String>
        cltv_delta: <Locktime Delta Number>
        fee_rate: <Fees Charged in Millitokens Per Million Number>
        [is_disabled]: <Channel is Disabled Bool>
        max_htlc_mtokens: <Maximum HLTC Millitokens value String>
        min_htlc_mtokens: <Minimum HTLC Millitokens Value String>
      }
      public_key: <Public Key Hex String>
      reason: <Failure Reason String>
      route: {
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        mtokens: <Total Millitokens To Pay String>
        safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
        safe_tokens: <Payment Tokens Rounded Up Number>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
      }
      [timeout_height]: <Failure Related CLTV Timeout Height Number>
      [update]: {
        chain: <Chain Id Hex String>
        channel_flags: <Channel Flags Number>
        extra_opaque_data: <Extra Opaque Data Hex String>
        message_flags: <Message Flags Number>
        signature: <Channel Update Signature Hex String>
      }
    }

    @event 'success'
    {
      routes: [{
        fee: <Fee Paid Tokens Number>
        fee_mtokens: <Fee Paid Millitokens String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee_mtokens: <Hop Forward Fee Millitokens String>
          forward_mtokens: <Hop Forwarded Millitokens String>
          timeout: <Hop CLTV Expiry Block Height Number>
        }]
        id: <Payment Hash Hex String>
        is_confirmed: <Is Confirmed Bool>
        is_outgoing: <Is Outoing Bool>
        mtokens: <Total Millitokens Sent String>
        route: {
          fee: <Total Fee Tokens To Pay Number>
          fee_mtokens: <Total Fee Millitokens To Pay String>
          hops: [{
            channel: <Standard Format Channel Id String>
            fee: <Fee Number>
            fee_mtokens: <Fee Millitokens String>
            forward: <Forward Tokens Number>
            forward_mtokens: <Forward Millitokens String>
            public_key: <Public Key Hex String>
            timeout: <Timeout Block Height Number>
          }]
          mtokens: <Total Millitokens To Pay String>
          timeout: <Expiration Block Height Number>
          tokens: <Total Tokens To Pay Number>
        }
        safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
        safe_tokens: <Payment Tokens Rounded Up Number>
        secret: <Payment Secret Preimage Hex String>
        tokens: <Total Tokens Sent Number>
      }]
    }

## subscribeToMultiPathProbe

Subscribe to find multiple paths to a destination

This method is not supported on versions below LND 0.10.0

    {
      [allow_stacking]: [{
        from_public_key: <Allow Path Stacking From Public Key Hex String>
        to_public_key: <Allow Path Stacking To Public Key Hex String>
      }]
      cltv_delta: <Final CLTV Delta Number>
      [destination]: <Destination Public Key Hex String>
      [features]: [{
        bit: <Feature Bit Number>
      }]
      [ignore]: [{
        from_public_key: <Avoid Node With Public Key Hex String>
        [to_public_key]: <To Public Key Hex String>
      }]
      [incoming_peer]: <Pay In Through Public Key Hex String>
      lnd: <Authenticated LND API Object>
      [max_paths]: <Maximum Probe Paths Number>
      [max_timeout_height]: <Maximum CLTV Timeout Height Number>
      [mtokens]: <Smallest Path Liquidity Millitokens Number>
      [outgoing_channel]: <Out Through Channel Id String>
      [path_timeout_ms]: <Skip Individual Path Attempt After Milliseconds Number>
      [probe_timeout_ms]: <Fail Individual Probe After Milliseconds Number>
      [routes]: [[{
        [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
        [channel]: <Standard Format Channel Id String>
        [cltv_delta]: <CLTV Blocks Delta Number>
        [fee_rate]: <Fee Rate In Millitokens Per Million Number>
        public_key: <Forward Edge Public Key Hex String>
      }]]
    }

    @throws
    <Error Array>

    @returns
    <EventEmitter Object>

    @event 'error'
    <Error Array>

    @event 'evaluating'
    {
      tokens: <Tokens Number>
    }

    @event 'failure'
    {}

    @event 'probing'
    {
      route: {
        [confidence]: <Route Confidence Score Out Of One Million Number>
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        [messages]: [{
          type: <Message Type Number String>
          value: <Message Raw Value Hex Encoded String>
        }]
        mtokens: <Total Millitokens To Pay String>
        [payment]: <Payment Identifier Hex String>
        safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
        safe_tokens: <Payment Sent Tokens Rounded Up Number>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
        [total_mtokens]: <Total Millitokens String>
      }
    }

    @event 'routing_failure'
    {
      [channel]: <Standard Format Channel Id String>
      index: <Failure Index Number>
      [mtokens]: <Millitokens String>
      [policy]: {
        base_fee_mtokens: <Base Fee Millitokens String>
        cltv_delta: <Locktime Delta Number>
        fee_rate: <Fees Charged in Millitokens Per Million Number>
        [is_disabled]: <Channel is Disabled Bool>
        max_htlc_mtokens: <Maximum HLTC Millitokens Value String>
        min_htlc_mtokens: <Minimum HTLC Millitokens Value String>
        [public_key]: <Public Key Hex String>
        [updated_at]: <Updated At ISO 8601 Date String>
      }
      [public_key]: <Public Key Hex String>
      reason: <Failure Reason String>
      route: {
        [confidence]: <Route Confidence Score Out Of One Million Number>
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        [messages]: [{
          type: <Message Type Number String>
          value: <Message Raw Value Hex Encoded String>
        }]
        mtokens: <Total Millitokens To Pay String>
        [payment]: <Payment Identifier Hex String>
        safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
        safe_tokens: <Payment Sent Tokens Rounded Up Number>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
        [total_mtokens]: <Total Millitokens String>
      }
      [update]: {
        chain: <Chain Id Hex String>
        channel_flags: <Channel Flags Number>
        extra_opaque_data: <Extra Opaque Data Hex String>
        message_flags: <Message Flags Number>
        signature: <Channel Update Signature Hex String>
      }
    }

    @event 'routing_success'
    {
      route: {
        [confidence]: <Route Confidence Score Out Of One Million Number>
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        [messages]: [{
          type: <Message Type Number String>
          value: <Message Raw Value Hex Encoded String>
        }]
        mtokens: <Total Millitokens To Pay String>
        [payment]: <Payment Identifier Hex String>
        safe_fee: <Payment Forwarding Fee Rounded Up Tokens Number>
        safe_tokens: <Payment Sent Tokens Rounded Up Number>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
        [total_mtokens]: <Total Millitokens String>
      }
      [update]: {
        chain: <Chain Id Hex String>
        channel_flags: <Channel Flags Number>
        extra_opaque_data: <Extra Opaque Data Hex String>
        message_flags: <Message Flags Number>
        signature: <Channel Update Signature Hex String>
      }
    }

    @event 'success'
    {
      paths: [{
        channels: [<Standard Format Channel Id String>]
        fee: <Fee Amount Tokens>
        fee_mtokens: <Fee Amount Millitokens String>
        liquidity: <Liquidity Total Tokens>
        relays: [<Relaying Node Public Key Hex String>]
      }]
    }

## subscribeToStreamingPay

Subscribe to stream a payment as a series of payments

Each payment is sized to the most that a single route can carry, and the
caller answers these events to make the payments:

`waiting_for_invoice`: Ask the destination for an invoice for `mtokens` and
call back with the payment request. Call back with `is_amount_too_high` when
the destination turns the amount down, and smaller amounts will be tried.

`waiting_for_route`: Find a route to the destination, for example with
`probeForRoute`, and call back with it. Call back without a route to end the
stream.

`waiting_for_payment`: Pay the route through the same `lnd`, for example with
`payViaRoutes`, and call back once the attempt is over, whether it settled or
failed. The outcome of the payment is looked up in `lnd`, and a payment that
settled is emitted as `paid`. A callback error only ends the stream when `lnd`
has no record of the payment.

A failed payment makes later payments smaller. A first rejection by the
destination gets a new invoice for the same amount instead, but every rejection
counts as a failed payment. The stream ends when there is no route, when the
invoice or route callback has an error, when the fee budget runs out, when a
route goes over the max timeout height, or when payments fail or invoices
expire three times in a row at the same amount.
Errors carry the totals paid so far. The stream succeeds once less than a
minimum payment, 100,000 sats by default, is left to pay.

A route that can't carry a minimum payment, or where a fee went up during the
search, is skipped and another route is asked for. There is no limit on how
many routes are skipped, so keep a deadline in the `waiting_for_route` listener
and call back without a route once it passes.

    {
      [evaluation_delay_ms]: <Evaluation Delay Milliseconds Number>
      lnd: <Authenticated LND API Object>
      max_fee_rate: <Max Fee Rate Across All Payments Per Million Number>
      [max_shard_mtokens]: <Maximum Single Payment Millitokens String>
      [max_timeout_height]: <Maximum CLTV Timeout Height Number>
      [min_shard_mtokens]: <Smallest Invoice To Ask For Millitokens String>
      mtokens: <Maximum Total Millitokens To Pay String>
    }

    @throws
    <Error Array>

    @returns
    <EventEmitter Object>

    @event 'error'
    <Error Array>

    @event 'evaluating'
    {
      tokens: <Tokens Number>
    }

    @event 'paid'
    {
      fee_mtokens: <Fee Paid Millitokens String>
      id: <Payment Hash Hex String>
      mtokens: <Delivered Millitokens String>
      secret: <Payment Preimage Hex String>
    }

    @event 'success'
    {
      fee_mtokens: <Total Fees Paid Millitokens String>
      mtokens: <Total Paid Millitokens String>
    }

    @event 'waiting_for_invoice' (args, cbk)
    {
      mtokens: <Invoice Amount Millitokens String>
    }

    cbk(err, {
      [is_amount_too_high]: <Service Turned Down Amount Bool>
      [request]: <BOLT 11 Payment Request String>
    })

    @event 'waiting_for_payment' (args, cbk)
    {
      id: <Payment Hash Hex String>
      route: {
        fee: <Total Fee Tokens To Pay Number>
        fee_mtokens: <Total Fee Millitokens To Pay String>
        hops: [{
          channel: <Standard Format Channel Id String>
          fee: <Fee Number>
          fee_mtokens: <Fee Millitokens String>
          forward: <Forward Tokens Number>
          forward_mtokens: <Forward Millitokens String>
          public_key: <Public Key Hex String>
          timeout: <Timeout Block Height Number>
        }]
        mtokens: <Total Millitokens To Pay String>
        [payment]: <Payment Identifier Hex String>
        timeout: <Expiration Block Height Number>
        tokens: <Total Tokens To Pay Number>
        [total_mtokens]: <Total Millitokens String>
      }
    }

    cbk(err)

    @event 'waiting_for_route' (args, cbk)
    {
      cltv_delta: <Final CLTV Delta Number>
      destination: <Destination Public Key Hex String>
      features: [{
        bit: <Feature Bit Number>
      }]
      max_fee_mtokens: <Maximum Fee For Minimum Payment Millitokens String>
      [max_timeout_height]: <Maximum CLTV Timeout Height Number>
      mtokens: <Minimum Payment Millitokens String>
      payment: <Payment Identifier Hex String>
      [routes]: [[{
        [base_fee_mtokens]: <Base Routing Fee In Millitokens String>
        [channel]: <Standard Format Channel Id String>
        [cltv_delta]: <CLTV Blocks Delta Number>
        [fee_rate]: <Fee Rate In Millitokens Per Million Number>
        public_key: <Forward Edge Public Key Hex String>
      }]]
      total_mtokens: <Minimum Payment Millitokens String>
    }

    cbk(err, {
      [route]: {
        hops: [{
          channel: <Standard Format Channel Id String>
          public_key: <Public Key Hex String>
        }]
      }
    })

Example:

```node
const {payViaRoutes, probeForRoute} = require('ln-service');
const {subscribeToStreamingPay} = require('probing');

// Stop looking for routes after ten minutes
const deadline = Date.now() + 1000 * 60 * 10;

const sub = subscribeToStreamingPay({lnd, max_fee_rate: 500, mtokens});

// Get an invoice for an amount from the LNURL service
sub.on('waiting_for_invoice', ({mtokens}, cbk) => getRequest({mtokens}, cbk));

// Find a route to the destination, through the same lnd
sub.on('waiting_for_route', (args, cbk) => {
  // Calling back without a route ends the stream with NoRouteFound
  if (Date.now() > deadline) {
    return cbk();
  }

  return probeForRoute({...args, ignore, lnd}, cbk);
});

// Pay the route, through the same lnd
sub.on('waiting_for_payment', ({id, route}, cbk) => {
  return payViaRoutes({id, lnd, routes: [route]}, cbk);
});

sub.on('error', err => console.error(err));
sub.on('success', paid => console.log(paid.mtokens, paid.fee_mtokens));
```
