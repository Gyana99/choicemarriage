'use strict';

const { _internal: dash } = require('../../src/controllers/dashboardController');
const { _internal: audit } = require('../../src/middleware/adminAudit');
const routes = require('../../src/routes');

describe('dashboard statistics input', () => {
  test('no range = lifetime, growth over the last 30 days', () => {
    const inp = dash.readInput({ tz: '+05:30' });
    expect(inp.view).toBe('analytics');
    expect(inp.from).toBeNull();
    expect(inp.prevTo < inp.curFrom).toBe(true);
  });

  test('range: previous period has the same length', () => {
    const inp = dash.readInput({ from: '2024-01-01', to: '2024-01-31', view: 'overview' });
    expect(inp.view).toBe('overview');
    expect(inp.prevFrom).toBe('2023-12-01');
    expect(inp.prevTo).toBe('2023-12-31');
    expect(inp.firstMonth).toBe('2024-01');
  });

  test('bad ranges and zones are refused or ignored', () => {
    expect(dash.readInput({ from: '2024-02-30', to: '2024-03-01' }).error).toBeTruthy();
    expect(dash.readInput({ from: '2024-03-01', to: '2024-02-01' }).error).toBeTruthy();
    expect(dash.readInput({ from: '2024-01-01' }).error).toBeTruthy();
    expect(dash.readInput({ tz: "'; DROP TABLE x; --" }).tz).toBe('+05:30');
  });

  test('growth: null when there is nothing to compare with', () => {
    expect(dash.growth(5, 0)).toBeNull();
    expect(dash.growth(0, 0)).toBe(0);
    expect(dash.growth(15, 10)).toBe(50);
    expect(dash.growth(5, 10)).toBe(-50);
  });

  test('series are zero-filled and bucketed by week, month and year', () => {
    const inp = dash.readInput({ from: '2024-01-01', to: '2024-01-14' });
    const s = dash.buildSeries({ a: new Map([['2024-01-02', 2], ['2024-01-10', 3]]) }, inp);
    expect(s.day.labels.length).toBe(14);
    expect(s.day.a.reduce((x, y) => x + y, 0)).toBe(5);
    expect(s.week.labels).toEqual(['2024-01-01', '2024-01-08']);
    expect(s.week.a).toEqual([2, 3]);
    expect(s.month.a).toEqual([5]);
    expect(s.year.labels).toEqual(['2024']);
  });

  test('alerts list only what is waiting', () => {
    const alerts = dash.alertsOf({ profiles: 3, paymentSlips: 0, idProofs: 1 }, { expiring: 0 });
    expect(alerts.map((a) => a.key)).toEqual(['pendingProfiles', 'idProofs']);
  });
});

describe('admin activity log', () => {
  test('keeps the table and member id, not the data', () => {
    const info = audit.describe({ body: { table: 'user_info', type: 'Delete', data: { user_email: 'x@y.z' }, whereConditions: { user_id: 'CM123' } } });
    expect(info).toEqual({ table: 'user_info', type: 'Delete', target: 'CM123' });
  });

  test('a JSON answer with success false is not logged', () => {
    expect(audit.reportsFailure('{"success":false}')).toBe(true);
    expect(audit.reportsFailure('{"success":true}')).toBe(false);
    expect(audit.reportsFailure('not json')).toBe(false);
  });

  test('/dashboardStats is admin only', () => {
    expect(routes.ADMIN_ONLY.has('/dashboardStats')).toBe(true);
  });
});
