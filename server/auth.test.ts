import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  signTableAccessToken,
  signToken,
  verifyPassword,
  verifyTableAccessToken,
  verifyToken,
} from './auth';

test('scrypt password hashing and constant-time verification', () => {
  const hashed = hashPassword('ceylon-2026');
  assert.ok(hashed.includes(':'));
  assert.equal(verifyPassword('ceylon-2026', hashed), true);
  assert.equal(verifyPassword('wrong-pass', hashed), false);
  assert.equal(verifyPassword('ceylon-2026', 'invalid-format'), false);
});

test('HMAC token signing verifies valid tokens and rejects tampering or expiry', () => {
  const token = signToken({
    userId: 'usr-1',
    restaurantId: 'rest-1',
    role: 'restaurant_owner',
  });
  const decoded = verifyToken(token);
  assert.ok(decoded);
  assert.equal(decoded.userId, 'usr-1');
  assert.equal(decoded.restaurantId, 'rest-1');
  assert.equal(decoded.role, 'restaurant_owner');

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifyToken(tampered), null);

  const expired = signToken(
    { userId: 'usr-1', restaurantId: null, role: 'super_admin' },
    -10,
  );
  assert.equal(verifyToken(expired), null);
});

test('table access token signing verifies valid tokens and rejects tampering or expiry', () => {
  const token = signTableAccessToken({
    sessionId: 'tsess-1',
    restaurantId: 'rest-1',
    tableId: 'tbl-5',
    guestDeviceId: 'dev-123',
  });
  const decoded = verifyTableAccessToken(token);
  assert.ok(decoded);
  assert.equal(decoded.kind, 'table_access');
  assert.equal(decoded.sessionId, 'tsess-1');
  assert.equal(decoded.tableId, 'tbl-5');
  assert.equal(decoded.guestDeviceId, 'dev-123');

  const tampered = `${token.slice(0, -3)}xxx`;
  assert.equal(verifyTableAccessToken(tampered), null);

  const expired = signTableAccessToken(
    {
      sessionId: 'tsess-1',
      restaurantId: 'rest-1',
      tableId: 'tbl-5',
      guestDeviceId: 'dev-123',
    },
    -5,
  );
  assert.equal(verifyTableAccessToken(expired), null);
});
