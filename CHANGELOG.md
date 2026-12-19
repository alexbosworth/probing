# Versions

## Version 7.2.1

- `subscribeToMultiPathPay`: Add `lookup_timeout_ms` to limit the wait for the
    status of a payment that may not have been sent
- `subscribeToStreamingPay`: Add `max_timeout_height` to limit the timeout
    height of probes and payments

## Version 7.1.1

- `subscribeToStreamingPay`: Add method to stream a payment to a destination
    that makes invoices on demand

## Version 7.0.2

- `subscribeToFindMaxPayable`: Fix probes not using the first hop channel
- `subscribeToMultiPathProbe`: Fix probes not using the first hop channel

## Version 7.0.1

- Node.js 22 or higher is now required

## Version 6.0.0

- Node.js 20 or higher is now required

## Version 5.0.4

- Node.js 18 or higher is now required

## Version 4.0.0

- Node.js 16 or higher is now required

## Version 3.0.1

- Node.js 14 or higher is now required

## Version 2.0.6

- Node.js 12.20.0 or higher is now required

## Version 1.3.6

- `subscribeToFindMaxPayable`: Add support for passing route hints with `routes`

## Version 1.3.1

- `subscribeToMultiPathProbe`: Add `allow_stacking` to allow stacking of HTLCs on an edge

## Version 1.2.1

- `getSyntheticOutIgnores`: Add method to generate out restriction ignores
- `subscribeToMultiPathPay`: Add method to make a payment over multiple paths

## Version 1.1.0

- `subscribeToMultiPathProbe`: Add method to probe across multiple paths

## Version 1.0.1

- `subscribeToFindMaxPayable`: Add method to find max payable across paths