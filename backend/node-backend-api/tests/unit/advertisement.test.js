'use strict';

const { _internal } = require('../../src/controllers/advertisementController');

describe('advertisement validation', () => {
  test('redirect URL: http(s) and site paths only', () => {
    expect(_internal.cleanRedirectUrl('')).toBe('');
    expect(_internal.cleanRedirectUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(_internal.cleanRedirectUrl('/membership')).toBe('/membership');
    expect(_internal.cleanRedirectUrl('javascript:alert(1)')).toBeNull();
    expect(_internal.cleanRedirectUrl('//evil.example')).toBeNull();
    expect(_internal.cleanRedirectUrl('data:text/html,x')).toBeNull();
  });

  test('cities: JSON, comma list or objects', () => {
    expect(_internal.cleanCities('["A","B","A"]')).toEqual(['A', 'B']);
    expect(_internal.cleanCities('A, B')).toEqual(['A', 'B']);
    expect(_internal.cleanCities([{ city_name: 'C' }])).toEqual(['C']);
  });

  test('create requires position, expiry and a city unless global', () => {
    expect(_internal.readFields({ type: 9, expirydate: 'x', global: 0 }, { creating: true }).errors.length).toBe(3);
    const ok = _internal.readFields({ type: '2', expirydate: '2030-01-01', global: 1, redirect_url: '/plans', sort_order: '3' }, { creating: true });
    expect(ok.errors).toEqual([]);
    expect(ok.row).toMatchObject({ type: 2, global: 1, redirect_url: '/plans', sort_order: 3, city: '[]' });
  });

  test('start date must not be after expiry', () => {
    const r = _internal.readFields({ type: 1, expirydate: '2030-01-01', start_date: '2030-02-01', global: 1 }, { creating: true });
    expect(r.errors).toContain('Start date must be on or before the expiry date.');
  });
});
