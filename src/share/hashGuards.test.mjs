import assert from 'node:assert/strict';
import test from 'node:test';
import { ALT_MAX_M, ALT_MIN_M, guardShareState } from './hashGuards.js';

const base = {
  lat: 37.77,
  lon: -122.42,
  alt: 800,
  heading: 0,
  pitch: -35,
  roll: 0,
  bloomVersion: 2,
  hudVariant: 'tactical',
  mapStack: 'photoreal',
  extra: 'kept',
};

test('a normal view passes through unchanged', () => {
  assert.deepEqual(guardShareState(base), base);
});

test('no state, or a non-finite position, restores nothing', () => {
  assert.equal(guardShareState(null), null);
  assert.equal(guardShareState({ ...base, lat: NaN }), null);
  assert.equal(guardShareState({ ...base, lon: Infinity }), null);
});

test('latitude clamps to the poles; longitude is periodic and kept as given', () => {
  assert.equal(guardShareState({ ...base, lat: 500 }).lat, 90);
  assert.equal(guardShareState({ ...base, lat: -91 }).lat, -90);
  assert.equal(guardShareState({ ...base, lon: 262.2569 }).lon, 262.2569);
});

test('altitude stays between the surface and past the Moon', () => {
  assert.equal(guardShareState({ ...base, alt: -1e6 }).alt, ALT_MIN_M);
  assert.equal(guardShareState({ ...base, alt: 1e308 }).alt, ALT_MAX_M);
  assert.equal(guardShareState({ ...base, alt: NaN }).alt, 800);
});

test('pitch clamps to straight up/down; heading and roll stay periodic', () => {
  const s = guardShareState({ ...base, heading: 725, pitch: -400, roll: 360 });
  assert.equal(s.pitch, -90);
  assert.equal(s.heading, 725);
  assert.equal(s.roll, 360);
  assert.equal(guardShareState({ ...base, heading: NaN }).heading, 0);
});

test('free-text fields are whitelisted, so a crafted hash cannot smuggle markup', () => {
  const s = guardShareState({
    ...base,
    hudVariant: '<img src=x onerror=alert(1)>',
    mapStack: '"><script>alert(1)</script>',
    bloomVersion: 99,
  });
  assert.equal(s.hudVariant, 'tactical');
  assert.equal(s.mapStack, 'photoreal');
  assert.equal(s.bloomVersion, 1);
});

test('legacy HUD names that old links carry still restore', () => {
  assert.equal(
    guardShareState({ ...base, hudVariant: 'CYBER' }).hudVariant,
    'cyber',
  );
});

test('offline mode opens every link on the bundled map', () => {
  assert.equal(
    guardShareState({ ...base, mapStack: 'esri-imagery' }, { offline: true })
      .mapStack,
    'offline',
  );
  assert.equal(
    guardShareState({ ...base, mapStack: 'esri-imagery' }, { offline: false })
      .mapStack,
    'esri-imagery',
  );
});
