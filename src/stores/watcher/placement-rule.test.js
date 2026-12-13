import httpRequest from 'client/client/request';
import { PlacementRuleStore } from './placement-rule';

const R1 = { name: 'web', type: 'affinity', instances: ['vm-a', 'vm-b'] };
const R2 = { name: 'db', type: 'anti-affinity', instances: ['vm-c'] };

const audit = (state, rules) => ({
  uuid: 'audit-1',
  name: 'cube-vm-placement-rules',
  state,
  parameters: { rules },
});

const servers = {
  'vm-a': { id: 'vm-a', name: 'a', 'OS-EXT-SRV-ATTR:host': 'cc1' },
  'vm-b': { id: 'vm-b', name: 'b', 'OS-EXT-SRV-ATTR:host': 'cc2' },
};

// Mock at the HTTP layer: the audit list, and servers by id (vm-c is gone).
const mockHttp = (audits) => {
  const calls = { patch: [], post: [], delete: [] };
  jest.spyOn(httpRequest.request, 'get').mockImplementation((url) => {
    if (url.endsWith('audits/detail')) {
      return Promise.resolve({ audits });
    }
    const match = url.match(/servers\/([^/]+)$/);
    if (match && servers[match[1]]) {
      return Promise.resolve({ server: servers[match[1]] });
    }
    const status = url.endsWith('vm-down') ? 503 : 404;
    return Promise.reject(
      Object.assign(new Error(url), { response: { status } })
    );
  });
  ['patch', 'post', 'delete'].forEach((method) => {
    jest.spyOn(httpRequest.request, method).mockImplementation((url, data) => {
      calls[method].push({ url, data });
      return Promise.resolve({});
    });
  });
  return calls;
};

describe('PlacementRuleStore', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lists the audit rules with where their VMs run now', async () => {
    mockHttp([audit('ONGOING', [R1, R2])]);
    const rows = await new PlacementRuleStore().fetchList();
    expect(rows.map((it) => it.id)).toEqual(['web', 'db']);
    const [web, db] = rows;
    expect(web.members).toEqual([
      { id: 'vm-a', name: 'a', host: 'cc1' },
      { id: 'vm-b', name: 'b', host: 'cc2' },
    ]);
    expect(web.status).toBe('unmet');
    // a deleted VM drops out of the members
    expect(db.members).toEqual([]);
    expect(db.status).toBe('met');
  });

  it('keeps a VM it cannot look up, so an edit does not drop it', async () => {
    mockHttp([audit('ONGOING', [{ ...R1, instances: ['vm-a', 'vm-down'] }])]);
    const [web] = await new PlacementRuleStore().fetchList();
    expect(web.members.map((it) => it.id)).toEqual(['vm-a', 'vm-down']);
    expect(web.status).toBe('unknown');
  });

  it('lists nothing before the first rule creates the audit', async () => {
    mockHttp([]);
    const store = new PlacementRuleStore();
    expect(await store.fetchList()).toEqual([]);
    expect(store.auditState).toBeNull();
  });

  it('records the audit state for the page to warn about', async () => {
    mockHttp([audit('FAILED', [R1])]);
    const store = new PlacementRuleStore();
    await store.fetchList();
    expect(store.auditState).toBe('FAILED');
  });

  it('patches the rules of a running audit, keeping the others', async () => {
    const calls = mockHttp([audit('ONGOING', [R1, R2])]);
    const changed = { ...R1, type: 'anti-affinity' };
    await new PlacementRuleStore().updateRule('web', changed);
    expect(calls.post).toEqual([]);
    expect(calls.patch).toHaveLength(1);
    expect(calls.patch[0].url).toMatch(/audits\/audit-1$/);
    expect(calls.patch[0].data).toEqual([
      { op: 'replace', path: '/parameters', value: { rules: [changed, R2] } },
    ]);
  });

  it('creates the audit with the first rule', async () => {
    const calls = mockHttp([]);
    await new PlacementRuleStore().createRule(R1);
    expect(calls.patch).toEqual([]);
    expect(calls.post).toHaveLength(1);
    expect(calls.post[0].data).toEqual({
      name: 'cube-vm-placement-rules',
      audit_type: 'CONTINUOUS',
      interval: '60',
      auto_trigger: true,
      goal: 'unclassified',
      strategy: 'vm_placement_rules',
      parameters: { rules: [R1] },
    });
  });

  it('replaces an audit that stopped, carrying its rules over', async () => {
    const calls = mockHttp([audit('SUSPENDED', [R1])]);
    await new PlacementRuleStore().createRule(R2);
    expect(calls.delete.map((it) => it.url)).toEqual([
      expect.stringMatching(/audits\/audit-1$/),
    ]);
    expect(calls.post[0].data.parameters).toEqual({ rules: [R1, R2] });
  });

  it('refuses a second rule with the same name', async () => {
    const calls = mockHttp([audit('ONGOING', [R1])]);
    await expect(new PlacementRuleStore().createRule(R1)).rejects.toThrow();
    expect(calls.patch).toEqual([]);
  });

  it('deletes one rule and keeps the audit running', async () => {
    const calls = mockHttp([audit('ONGOING', [R1, R2])]);
    await new PlacementRuleStore().deleteRule('web');
    expect(calls.patch[0].data[0].value).toEqual({ rules: [R2] });
  });
});
