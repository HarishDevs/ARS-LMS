'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sign } = require('../src/services/cloud');

// The "GET Object" example from the Amazon S3 Signature Version 4 documentation
test('request signing matches the published S3 example', () => {
  const h = sign({ method: 'GET', path: '/test.txt', region: 'us-east-1', now: new Date('2013-05-24T00:00:00Z'),
    keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    headers: { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' } });
  assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});
