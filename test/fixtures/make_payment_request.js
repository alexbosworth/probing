const {createPrivateKey} = require('crypto');
const {sign} = require('crypto');

const {createSignedRequest} = require('ln-service');
const {createUnsignedRequest} = require('ln-service');

const asBase64Url = hex => Buffer.from(hex, 'hex').toString('base64url');
const bufferAsHex = buffer => buffer.toString('hex');
const curve = 'secp256k1';
const curveOrderHigh = 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFE';
const curveOrderLow = 'BAAEDCE6AF48A03BBFD25E8CD0364141';
const defaultCltvDelta = 40;
const defaultExpiresAt = '2100-01-01T00:00:00.000Z';
const defaultFeatures = [{bit: 8}, {bit: 14}, {bit: 17}];
const defaultId = '02'.repeat(32);
const defaultMtokens = '100000000';
const digest = 'sha256';
const hexAsBuffer = hex => Buffer.from(hex, 'hex');
const network = 'bitcoin';
const sComponentByteLength = 32;

// Fixed keys for test destinations, the compressed public key is the x and y
const keys = [
  {
    private_key: '01'.repeat(32),
    x: '1b84c5567b126440995d3ed5aaba0565d71e1834604819ff9c17f5e9d5dd078f',
    y: '70beaf8f588b541507fed6a642c5ab42dfdf8120a7f639de5122d47a69a8e8d1',
  },
  {
    private_key: '02'.repeat(32),
    x: '4d4b6cd1361032ca9bd2aeb9d900aa4d45d9ead80ac9423374c451a7254d0766',
    y: '2a3eada2d0fe208b6d257ceb0f064284662e857f57b66b54c198bd310ded36d0',
  },
];

// Derive the compressed public key from the x and y coordinates
const publicKey = ({x, y}) => {
  const isOdd = !!(parseInt(y.slice(-1), 16) % 2);

  return `${isOdd ? '03' : '02'}${x}`;
};

/** Make a signed BOLT 11 payment request for tests

  A request with blinded paths is signed with an ephemeral key

  {
    [cltv_delta]: <CLTV Delta Number>
    [created_at]: <Created At ISO 8601 Date String>
    [expires_at]: <Expires At ISO 8601 Date String>
    [id]: <Payment Hash Hex String>
    [is_amountless]: <Omit The Amount Bool>
    [key]: <Destination Key Index Number>
    [mtokens]: <Millitokens String>
    [paths]: [{
      base_fee_mtokens: <Accumulated Base Fee Millitokens String>
      cltv_delta: <Accumulated CLTV Expiry Delta Number>
      fee_rate: <Accumulated Fee Rate Millitokens Per Million Number>
      hops: [{
        encrypted_data: <Encrypted Recipient Data Hex String>
        relay_key: <Relaying Node Public Key Hex String>
      }]
      key: <First Hop Path Key Public Key Hex String>
      max_htlc_mtokens: <Maximum HTLC Millitokens String>
      min_htlc_mtokens: <Minimum HTLC Millitokens String>
    }]
    [payment]: <Payment Identifier Hex String>
    [routes]: [[{
      [base_fee_mtokens]: <Base Fee Millitokens String>
      [channel]: <Standard Format Channel Id String>
      [cltv_delta]: <Final CLTV Expiration Blocks Delta Number>
      [fee_rate]: <Fee Rate Millitokens Per Million Number>
      public_key: <Forward Edge Public Key Hex String>
    }]]
  }

  @returns
  {
    destination: <Destination Public Key Hex String>
    id: <Payment Hash Hex String>
    request: <BOLT 11 Payment Request String>
  }
*/
module.exports = args => {
  const id = args.id || defaultId;
  const key = keys[args.key || Number()];

  const destination = publicKey(key);

  const unsigned = createUnsignedRequest({
    id,
    network,
    cltv_delta: args.cltv_delta || defaultCltvDelta,
    created_at: args.created_at,
    description: 'test',
    destination: !!args.paths ? undefined : destination,
    expires_at: args.expires_at || defaultExpiresAt,
    features: defaultFeatures,
    mtokens: !!args.is_amountless ? undefined : args.mtokens || defaultMtokens,
    paths: args.paths,
    payment: args.payment,
    routes: args.routes,
  });

  // Exit early when the request has blinded paths and is self-signed
  if (!!args.paths) {
    const {hrp, tags} = unsigned;

    const {request} = createSignedRequest({hrp, tags});

    return {id, request, destination: undefined};
  }

  const privateKey = createPrivateKey({
    format: 'jwk',
    key: {
      crv: curve,
      d: asBase64Url(key.private_key),
      kty: 'EC',
      x: asBase64Url(key.x),
      y: asBase64Url(key.y),
    },
  });

  const signature = sign(digest, hexAsBuffer(unsigned.preimage), {
    dsaEncoding: 'ieee-p1363',
    key: privateKey,
  });

  // Use the low S form of the signature
  const order = BigInt(`0x${curveOrderHigh}${curveOrderLow}`);
  const r = signature.subarray(Number(), sComponentByteLength);
  const sHex = bufferAsHex(signature.subarray(sComponentByteLength));

  const s = BigInt(`0x${sHex}`);

  const lowS = s > order / BigInt(2) ? order - s : s;

  const lowSHex = lowS.toString(16).padStart(sComponentByteLength * 2, '0');

  const lowSignature = Buffer.concat([r, hexAsBuffer(lowSHex)]);

  const {request} = createSignedRequest({
    destination,
    hrp: unsigned.hrp,
    signature: bufferAsHex(lowSignature),
    tags: unsigned.tags,
  });

  return {destination, id, request};
};
