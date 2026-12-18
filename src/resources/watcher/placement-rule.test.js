import { getRuleStatus, isRuleMet } from './placement-rule';

const rule = (type, hosts) => ({ name: 'r', type, instances: [], hosts });

describe('isRuleMet, as the vm_placement_rules strategy decides it', () => {
  it('affinity holds on one host', () => {
    expect(isRuleMet(rule('affinity'), ['cc1', 'cc1'])).toBe(true);
    expect(isRuleMet(rule('affinity'), ['cc1', 'cc2'])).toBe(false);
    expect(isRuleMet(rule('affinity'), [])).toBe(true);
  });

  it('anti-affinity holds when no two share a host', () => {
    expect(isRuleMet(rule('anti-affinity'), ['cc1', 'cc2'])).toBe(true);
    expect(isRuleMet(rule('anti-affinity'), ['cc1', 'cc2', 'cc1'])).toBe(false);
  });

  it('host rules check the listed hosts', () => {
    const on = rule('host-affinity', ['cc1', 'cc2']);
    expect(isRuleMet(on, ['cc1', 'cc2'])).toBe(true);
    expect(isRuleMet(on, ['cc1', 'cc3'])).toBe(false);
    const off = rule('host-anti-affinity', ['cc1']);
    expect(isRuleMet(off, ['cc2', 'cc3'])).toBe(true);
    expect(isRuleMet(off, ['cc2', 'cc1'])).toBe(false);
  });

  it('a disabled rule reports disabled whatever the hosts', () => {
    expect(
      getRuleStatus({ ...rule('affinity'), enabled: false }, ['cc1', 'cc2'])
    ).toBe('disabled');
    expect(getRuleStatus(rule('affinity'), ['cc1', 'cc2'])).toBe('unmet');
    expect(getRuleStatus(rule('affinity'), ['cc1'])).toBe('met');
  });

  it('a rule is unknown with a type the strategy skips or a VM without a host', () => {
    expect(getRuleStatus(rule('soft-affinity'), ['cc1'])).toBe('unknown');
    expect(getRuleStatus(rule('affinity'), ['cc1', undefined])).toBe('unknown');
    expect(
      getRuleStatus({ ...rule('affinity'), enabled: false }, ['cc1', undefined])
    ).toBe('disabled');
  });
});
