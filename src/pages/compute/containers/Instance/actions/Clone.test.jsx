import Notify from 'components/Notify';
import { cloneApi } from 'src/apis/cloneApi';
import { Clone, cloneNetworks, sourceNicNetworks, watchClone } from './Clone';

// The Action base pulls in webpack-only imports (loader syntax, images) that
// jest cannot load. The clone logic below needs none of them.
jest.mock('containers/Action', () => ({
  ModalAction: function ModalAction() {},
}));
jest.mock('stores/neutron/port', () => ({
  PortStore: function PortStore() {},
}));
jest.mock('components/Notify', () => ({
  success: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));
jest.mock('src/apis/cloneApi', () => ({
  cloneApi: { createClone: jest.fn(), getClone: jest.fn() },
}));
jest.mock('resources/nova/instance', () => ({
  isActiveOrShutOff: (it) => ['active', 'shutoff'].includes(it.status),
  isNotLocked: (it) => !it.locked,
  isNotDeleting: (it) => !it.deleting,
  isIronicInstance: (it) => !!it.ironic,
}));

// Messages read as their English source text.
global.t = (key) => key;

const noWait = () => Promise.resolve();

const address = (mac, addr) => ({
  'OS-EXT-IPS-MAC:mac_addr': mac,
  addr,
});

describe('Clone (cubecos#2316)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads the network of each source NIC in NIC order', () => {
    const addresses = {
      'net-b-name': [
        address('fa:00', '10.0.1.5'),
        address('fa:03', '10.0.1.6'),
      ],
      'net-a-name': [address('fa:01', '10.0.0.5'), address('fa:01', 'fd00::5')],
    };
    const ports = [
      { mac_address: 'fa:01', network_id: 'net-a' },
      { mac_address: 'fa:02', network_id: 'net-c' },
      { mac_address: 'fa:03', network_id: 'net-b' },
      { mac_address: 'fa:00', network_id: 'net-b' },
    ];
    expect(sourceNicNetworks(addresses, ports)).toEqual([
      'net-b',
      'net-b',
      'net-a',
      'net-c',
    ]);
    expect(sourceNicNetworks(undefined, [])).toEqual([]);
  });

  it('sends every source NIC only while the picked networks are unchanged', () => {
    const nics = ['net-b', 'net-b', 'net-a'];
    expect(cloneNetworks(['net-b', 'net-a'], nics)).toEqual(nics);
    expect(cloneNetworks(['net-a', 'net-b'], nics)).toEqual(nics);
    expect(cloneNetworks(['net-b'], nics)).toEqual(['net-b']);
    expect(cloneNetworks(['net-b', 'net-a', 'net-c'], nics)).toEqual([
      'net-b',
      'net-a',
      'net-c',
    ]);
    expect(cloneNetworks(['net-b', 'net-a'], undefined)).toEqual([
      'net-b',
      'net-a',
    ]);
  });

  it('hides the clone on the admin page and for locked or ironic instances', async () => {
    const allowed = (item, isAdminPage = false) =>
      Clone.allowed(item, { isAdminPage });
    await expect(allowed({ status: 'active' })).resolves.toBe(true);
    await expect(allowed({ status: 'shutoff' })).resolves.toBe(true);
    await expect(allowed({ status: 'error' })).resolves.toBe(false);
    await expect(allowed({ status: 'active', locked: true })).resolves.toBe(
      false
    );
    await expect(allowed({ status: 'active', ironic: true })).resolves.toBe(
      false
    );
    await expect(allowed({ status: 'active' }, true)).resolves.toBe(false);
  });

  it('sends the name and the networks in the chosen order', async () => {
    jest.useFakeTimers();
    cloneApi.createClone.mockResolvedValue({ id: 'task-1' });
    cloneApi.getClone.mockResolvedValue({ state: 'succeeded' });
    const action = Object.create(Clone.prototype);
    action.item = { id: 'server-1', name: 'web' };
    action.sourceNics = ['net-a', 'net-a'];

    await action.startClone({
      name: 'web-clone',
      network: { selectedRowKeys: ['net-b', 'net-a'] },
    });

    expect(cloneApi.createClone).toHaveBeenCalledWith('server-1', {
      name: 'web-clone',
      networks: ['net-b', 'net-a'],
    });
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('shows why the request was refused', async () => {
    const err = new Error('Request failed with status code 409');
    err.response = {
      data: { msg: 'server server-1 is BUILD; only ACTIVE or SHUTOFF' },
    };
    cloneApi.createClone.mockRejectedValue(err);
    const action = Object.create(Clone.prototype);
    action.item = { id: 'server-1', name: 'web' };

    await expect(
      action.startClone({
        name: 'web-clone',
        network: { selectedRowKeys: [] },
      })
    ).rejects.toBe(err);
    expect(Notify.error).toHaveBeenCalledWith(
      'Unable to clone instance {name}.',
      'server server-1 is BUILD; only ACTIVE or SHUTOFF'
    );
  });

  it('follows the task until it succeeds', async () => {
    cloneApi.getClone
      .mockResolvedValueOnce({ state: 'processing', step: 'snapshotting' })
      .mockResolvedValueOnce({ state: 'succeeded', serverId: 'server-2' });

    const task = await watchClone('task-1', 'web-clone', noWait);

    expect(task.serverId).toBe('server-2');
    expect(cloneApi.getClone).toHaveBeenCalledTimes(2);
    expect(Notify.success).toHaveBeenCalledWith('Instance {name} is cloned.');
    expect(Notify.warn).not.toHaveBeenCalled();
  });

  it('shows the quota refusal when the clone fails', async () => {
    cloneApi.getClone.mockResolvedValueOnce({
      state: 'failed',
      error: 'Quota exceeded for resources: snapshots',
    });

    await watchClone('task-1', 'web-clone', noWait);

    expect(Notify.error).toHaveBeenCalledWith(
      'Unable to clone instance {name}.',
      'Quota exceeded for resources: snapshots'
    );
  });

  it('warns about temporaries left by a clone that succeeded', async () => {
    cloneApi.getClone.mockResolvedValueOnce({
      state: 'succeeded',
      cleanupError: 'cannot remove snapshot s-1(busy)',
    });

    await watchClone('task-1', 'web-clone', noWait);

    expect(Notify.warn).toHaveBeenCalledWith(
      'Temporary resources of the clone {name} are left.',
      'cannot remove snapshot s-1(busy)'
    );
  });

  it('gives up after repeated lookup failures', async () => {
    cloneApi.getClone.mockRejectedValue(new Error('Network Error'));

    const task = await watchClone('task-1', 'web-clone', noWait);

    expect(task).toBeNull();
    expect(cloneApi.getClone).toHaveBeenCalledTimes(5);
    expect(Notify.error).toHaveBeenCalledWith(
      'Unable to follow the clone {name}.',
      'Network Error'
    );
  });

  it('stops following a clone that does not end, and says so', async () => {
    cloneApi.getClone.mockResolvedValue({ state: 'processing' });

    const task = await watchClone('task-1', 'web-clone', noWait);

    expect(task).toBeNull();
    // Every 3 seconds for 2 hours.
    expect(cloneApi.getClone).toHaveBeenCalledTimes(2400);
    expect(Notify.error).toHaveBeenCalledWith(
      'Unable to follow the clone {name}.',
      'It has not finished in {hours} hours. Check the instance list.'
    );
  });
});
