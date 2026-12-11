import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStaffAccessLocation,
  canOwnerSwitchServiceMode,
  calculateCartCount,
  calculateItemUnitPrice,
  calculateLineTotal,
  calculateOrderSubtotal,
  canTransitionOrderStatus,
  computeOrderFingerprint,
  formatLocationTitle,
  formatLkr,
  getEffectiveStaffScope,
  getNextOrderStatus,
  getRemainingCodeAttempts,
  getTrialDaysRemaining,
  isDeviceLockedOutForSession,
  isLocationAllowedForMode,
  isOpaqueQrUid,
  isRestaurantAccessible,
  isValidTablePinCode,
  matchesQrLocationToken,
  normalizeLocationType,
  normalizeServiceMode,
  normalizeStaffServiceScope,
  normalizeTablePinCode,
  pickLocalizedText,
  resolveEffectiveServiceMode,
  restoreAtScopedIndex,
  splitLocationsByType,
  validateCancelReason,
  validateLocationNumber,
  validateOrderSubmission,
} from './orderLogic';

test('pricing calculation handles option modifiers and quantities', () => {
  const unit = calculateItemUnitPrice(950, [
    {
      groupId: 'size',
      groupName: 'Size',
      choiceId: 'lg',
      choiceLabel: 'Large',
      priceDelta: 250,
    },
    {
      groupId: 'milk',
      groupName: 'Milk',
      choiceId: 'oat',
      choiceLabel: 'Oat Milk',
      priceDelta: 180,
    },
  ]);
  assert.equal(unit, 1380);
  const line = calculateLineTotal(unit, 2);
  assert.equal(line, 2760);
  assert.equal(calculateOrderSubtotal([{ lineTotal: 2760 }, { lineTotal: 640 }]), 3400);
  assert.equal(calculateCartCount([{ quantity: 2 }, { quantity: 1 }]), 3);
});

test('order status state machine enforces valid progression and terminal states', () => {
  assert.equal(canTransitionOrderStatus('received', 'preparing'), true);
  assert.equal(canTransitionOrderStatus('received', 'ready'), false);
  assert.equal(canTransitionOrderStatus('preparing', 'ready'), true);
  assert.equal(canTransitionOrderStatus('ready', 'served'), true);
  assert.equal(canTransitionOrderStatus('served', 'cancelled'), false);
  assert.equal(canTransitionOrderStatus('cancelled', 'preparing'), false);
  assert.equal(getNextOrderStatus('received'), 'preparing');
  assert.equal(getNextOrderStatus('served'), null);
});

test('cancellation reason requires meaningful text', () => {
  assert.equal(validateCancelReason('').valid, false);
  assert.equal(validateCancelReason('no').valid, false);
  const ok = validateCancelReason('Out of fresh hopper batter');
  assert.equal(ok.valid, true);
  assert.equal(ok.cleaned, 'Out of fresh hopper batter');
});

test('order submission validation and duplicate fingerprint detection', () => {
  assert.equal(
    validateOrderSubmission({ tableCode: '', idempotencyKey: 'abc12345', items: [] }).valid,
    false,
  );
  assert.equal(
    validateOrderSubmission({
      tableCode: 'T04',
      idempotencyKey: 'key-123456',
      items: [{ menuItemId: 'item-1', quantity: 2 }],
    }).valid,
    true,
  );

  const fpA = computeOrderFingerprint('r1', 't1', [
    { menuItemId: 'm2', quantity: 1, selectedOptionChoiceIds: ['b', 'a'] },
    { menuItemId: 'm1', quantity: 2 },
  ]);
  const fpB = computeOrderFingerprint('r1', 't1', [
    { menuItemId: 'm1', quantity: 2 },
    { menuItemId: 'm2', quantity: 1, selectedOptionChoiceIds: ['a', 'b'] },
  ]);
  assert.equal(fpA, fpB);
});

test('trial days and tenant accessibility checks', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  assert.equal(getTrialDaysRemaining('2026-12-20T00:00:00Z', now), 10);
  assert.equal(getTrialDaysRemaining('2026-12-01T00:00:00Z', now), 0);
  assert.equal(
    isRestaurantAccessible({ isActive: true, trialEndsAt: '2026-12-20T00:00:00Z' }, now),
    true,
  );
  assert.equal(
    isRestaurantAccessible({ isActive: false, trialEndsAt: '2026-12-20T00:00:00Z' }, now),
    false,
  );
});

test('localization fallback and LKR formatting', () => {
  assert.equal(pickLocalizedText('Ceylon Latte', 'සිලෝන් ලාටේ', 'si'), 'සිලෝන් ලාටේ');
  assert.equal(pickLocalizedText('Ceylon Latte', '', 'si'), 'Ceylon Latte');
  assert.equal(formatLkr(1250), 'LKR 1,250');
});

test('restoreAtScopedIndex restores deleted entries at original tenant slot without duplicates', () => {
  const list = [
    { id: 'a', restaurantId: 'r1', name: 'First' },
    { id: 'x', restaurantId: 'r2', name: 'Other' },
    { id: 'c', restaurantId: 'r1', name: 'Third' },
  ];
  const restored = restoreAtScopedIndex(
    list,
    { id: 'b', restaurantId: 'r1', name: 'Second' },
    1,
  );
  assert.deepEqual(
    restored.filter((i) => i.restaurantId === 'r1').map((i) => i.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    restoreAtScopedIndex(restored, { id: 'b', restaurantId: 'r1', name: 'Second' }, 0),
    restored,
  );
  const appended = restoreAtScopedIndex(
    list,
    { id: 'd', restaurantId: 'r1', name: 'Last' },
    99,
  );
  assert.deepEqual(
    appended.filter((i) => i.restaurantId === 'r1').map((i) => i.id),
    ['a', 'c', 'd'],
  );
});

test('location helpers distinguish dining tables from hotel rooms accurately', () => {
  assert.equal(normalizeLocationType('room', 'T01'), 'room');
  assert.equal(normalizeLocationType('table', 'R101'), 'table');
  assert.equal(normalizeLocationType(undefined, 'R101'), 'room');
  assert.equal(normalizeLocationType(undefined, 'S204'), 'room');
  assert.equal(normalizeLocationType(undefined, '305'), 'room');
  assert.equal(normalizeLocationType(undefined, 'T04'), 'table');

  assert.equal(formatLocationTitle('room', 'R101'), 'Room R101');
  assert.equal(formatLocationTitle('table', 'T04'), 'Table T04');
  assert.equal(formatLocationTitle(undefined, 'R202'), 'Room R202');

  assert.equal(validateLocationNumber(' r205 ').valid, true);
  assert.equal(validateLocationNumber(' r205 ').cleaned, 'R205');
  assert.equal(validateLocationNumber('invalid code!').valid, false);

  const split = splitLocationsByType([
    { number: 'T01', locationType: 'table' as const },
    { number: 'R101', locationType: 'room' as const },
    { number: 'S301' },
    { number: 'T02' },
  ]);
  assert.equal(split.tables.length, 2);
  assert.equal(split.rooms.length, 2);
});

test('3-way property service modes enforce owner lock when provisioned as single channel', () => {
  assert.equal(normalizeServiceMode('tables'), 'tables');
  assert.equal(normalizeServiceMode('rooms'), 'rooms');
  assert.equal(normalizeServiceMode('unknown'), 'tables_rooms');

  assert.equal(canOwnerSwitchServiceMode('tables'), false);
  assert.equal(canOwnerSwitchServiceMode('rooms'), false);
  assert.equal(canOwnerSwitchServiceMode('tables_rooms'), true);

  // Locked single-channel tenants ignore owner attempts to switch modes
  assert.equal(resolveEffectiveServiceMode('tables', 'rooms'), 'tables');
  assert.equal(resolveEffectiveServiceMode('tables', 'tables_rooms'), 'tables');
  assert.equal(resolveEffectiveServiceMode('rooms', 'tables'), 'rooms');
  assert.equal(resolveEffectiveServiceMode('rooms', 'tables_rooms'), 'rooms');

  // Hybrid tenants allow owner switching between tables, rooms, and both
  assert.equal(resolveEffectiveServiceMode('tables_rooms', 'tables'), 'tables');
  assert.equal(resolveEffectiveServiceMode('tables_rooms', 'rooms'), 'rooms');
  assert.equal(resolveEffectiveServiceMode('tables_rooms', 'tables_rooms'), 'tables_rooms');
  assert.equal(resolveEffectiveServiceMode('tables_rooms', undefined), 'tables_rooms');

  assert.equal(isLocationAllowedForMode('table', 'tables'), true);
  assert.equal(isLocationAllowedForMode('room', 'tables'), false);
  assert.equal(isLocationAllowedForMode('room', 'rooms'), true);
  assert.equal(isLocationAllowedForMode('table', 'rooms'), false);
  assert.equal(isLocationAllowedForMode('table', 'tables_rooms'), true);
  assert.equal(isLocationAllowedForMode('room', 'tables_rooms'), true);
});

test('staff channel scope strictly isolates dining floor vs hotel room service staff', () => {
  assert.equal(normalizeStaffServiceScope('tables'), 'tables');
  assert.equal(normalizeStaffServiceScope('rooms'), 'rooms');
  assert.equal(normalizeStaffServiceScope('other'), 'both');

  assert.equal(getEffectiveStaffScope('tables', 'tables_rooms'), 'tables');
  assert.equal(getEffectiveStaffScope('rooms', 'tables_rooms'), 'rooms');
  assert.equal(getEffectiveStaffScope('both', 'tables'), 'tables');
  assert.equal(getEffectiveStaffScope('both', 'rooms'), 'rooms');
  assert.equal(getEffectiveStaffScope('rooms', 'tables'), 'none');
  assert.equal(getEffectiveStaffScope('tables', 'rooms'), 'none');

  // Table chef cannot access rooms, Room runner cannot access dining tables
  assert.equal(canStaffAccessLocation('kitchen', 'tables', 'table', 'tables_rooms'), true);
  assert.equal(canStaffAccessLocation('kitchen', 'tables', 'room', 'tables_rooms'), false);
  assert.equal(canStaffAccessLocation('waiter', 'rooms', 'room', 'tables_rooms'), true);
  assert.equal(canStaffAccessLocation('waiter', 'rooms', 'table', 'tables_rooms'), false);

  // Owners can see active channels for the property, but never disabled channels
  assert.equal(canStaffAccessLocation('restaurant_owner', 'tables', 'room', 'tables_rooms'), true);
  assert.equal(canStaffAccessLocation('restaurant_owner', 'both', 'room', 'tables'), false);
});

test('opaque QR UIDs reject predictable table/room codes and match strictly by UID', () => {
  assert.equal(isOpaqueQrUid('T04', 'T04'), false);
  assert.equal(isOpaqueQrUid('cr-t04', 'T04'), false);
  assert.equal(isOpaqueQrUid('ceyl-r201-ab12', 'R201'), false);
  assert.equal(isOpaqueQrUid('short123', 'T04'), false);
  assert.equal(isOpaqueQrUid('9f4a2c8e1b7d30a6', 'T04'), true);

  const room = { number: 'R201', qrCodeToken: '7c3e91b4a0d825f1' };
  assert.equal(matchesQrLocationToken(room, '7c3e91b4a0d825f1'), true);
  assert.equal(matchesQrLocationToken(room, '7C3E91B4A0D825F1'), true);
  assert.equal(matchesQrLocationToken(room, 'R201'), false);
  assert.equal(matchesQrLocationToken(room, 'cr-r201'), false);
  assert.equal(matchesQrLocationToken(room, ''), false);
});

test('table one-time code normalization and 3-attempt lockout', () => {
  assert.equal(normalizeTablePinCode(' 48-29a '), '4829');
  assert.equal(isValidTablePinCode('4829'), true);
  assert.equal(isValidTablePinCode('482'), false);
  assert.equal(isValidTablePinCode('abcd'), false);

  assert.equal(getRemainingCodeAttempts(0), 3);
  assert.equal(getRemainingCodeAttempts(1), 2);
  assert.equal(getRemainingCodeAttempts(2), 1);
  assert.equal(getRemainingCodeAttempts(3), 0);
  assert.equal(getRemainingCodeAttempts(5), 0);

  const session = {
    failedAttemptsByDevice: { 'dev-a': 2, 'dev-b': 3 },
    lockedDeviceIds: ['dev-c'],
  };
  assert.equal(isDeviceLockedOutForSession(session, 'dev-a'), false);
  assert.equal(isDeviceLockedOutForSession(session, 'dev-b'), true);
  assert.equal(isDeviceLockedOutForSession(session, 'dev-c'), true);
  assert.equal(isDeviceLockedOutForSession(session, 'dev-new'), false);
});

