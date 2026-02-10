import {isAuthorized} from '../src/http';

describe('HTTP auth helper', () => {
  test('returns true for matching bearer token', () => {
    expect(isAuthorized('Bearer abc', 'abc')).toBe(true);
  });

  test('returns false for missing or mismatched header', () => {
    expect(isAuthorized(undefined, 'abc')).toBe(false);
    expect(isAuthorized('Bearer wrong', 'abc')).toBe(false);
    expect(isAuthorized('Basic abc', 'abc')).toBe(false);
  });
});
