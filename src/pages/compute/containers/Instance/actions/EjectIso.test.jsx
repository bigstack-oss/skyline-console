import client from 'client';
import { EjectIso } from './EjectIso';
import { deleteCreatedVolume } from './deleteCreatedVolume';

// The Action base pulls in webpack-only imports (loader syntax, images) that
// jest cannot load. The eject logic below needs none of them.
jest.mock('containers/Action', () => ({
  ModalAction: function ModalAction() {},
}));
jest.mock('client', () => ({
  nova: { servers: { volumeAttachments: { list: jest.fn() } } },
}));
jest.mock('./deleteCreatedVolume', () => ({ deleteCreatedVolume: jest.fn() }));
jest.mock('stores/nova/instance', () => ({}));
jest.mock('stores/nova/instance-volume', () => ({
  InstanceVolumeStore: function InstanceVolumeStore() {},
}));
jest.mock('stores/root', () => ({ checkEndpoint: () => true }));
jest.mock('resources/nova/instance', () => ({
  isActiveOrShutOff: (it) => ['active', 'shutoff'].includes(it.status),
  isIronicInstance: (it) => !!it.ironic,
  isNotLocked: (it) => !it.locked,
  isShutOff: (it) => it.status === 'shutoff',
}));
// resources/cinder/volume loads a UI component that reads a webpack global;
// isIsoVolume does not need it.
jest.mock('components/ImportStatus', () => () => null);

const isoVolume = {
  id: 'iso-vol',
  name: 'vm-alpine',
  origin_data: { volume_image_metadata: { disk_format: 'iso' } },
};
const virtioVolume = {
  id: 'virtio-vol',
  name: 'virtio-win',
  origin_data: { volume_image_metadata: { disk_format: 'iso' } },
};
const installDisk = { id: 'install-disk', origin_data: {} };

const createAction = (status) => {
  const action = Object.create(EjectIso.prototype);
  action.item = { id: 'server-1', name: 'vm', status };
  action.store = { detachVolume: jest.fn().mockResolvedValue({}) };
  action.volumeStore = {
    list: { data: [installDisk, isoVolume, virtioVolume], isLoading: false },
  };
  return action;
};

describe('EjectIso (cubecos#2294)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('offers only the ISO volumes', () => {
    expect(createAction('shutoff').isoVolumes.map((v) => v.id)).toEqual([
      'iso-vol',
      'virtio-vol',
    ]);
  });

  it('is offered from the list page, whose items keep attachments in origin_data', async () => {
    const listItem = {
      status: 'active',
      locked: false,
      origin_data: {
        'os-extended-volumes:volumes_attached': [{ id: 'iso-vol' }],
      },
    };
    await expect(EjectIso.allowed(listItem, {})).resolves.toBe(true);
    await expect(
      EjectIso.allowed({ status: 'active', origin_data: {} }, {})
    ).resolves.toBe(false);
    await expect(
      EjectIso.allowed({ ...listItem, ironic: true }, {})
    ).resolves.toBe(false);
  });

  it('blocks the submit until the instance is shut off', () => {
    expect(EjectIso.disableSubmit({ item: { status: 'active' } })).toBe(true);
    expect(EjectIso.disableSubmit({ item: { status: 'shutoff' } })).toBe(false);
  });

  it('detaches the picked ISOs and deletes only the ones nova created', async () => {
    client.nova.servers.volumeAttachments.list.mockResolvedValue({
      volumeAttachments: [
        { volumeId: 'install-disk', delete_on_termination: false },
        { volumeId: 'iso-vol', delete_on_termination: true },
        { volumeId: 'virtio-vol', delete_on_termination: false },
      ],
    });
    deleteCreatedVolume.mockResolvedValue(true);
    const action = createAction('shutoff');

    await action.ejectIsos({
      volumes: { selectedRowKeys: ['iso-vol', 'virtio-vol'] },
    });

    expect(action.store.detachVolume).toHaveBeenCalledWith({
      id: 'server-1',
      volumes: ['iso-vol'],
    });
    expect(action.store.detachVolume).toHaveBeenCalledWith({
      id: 'server-1',
      volumes: ['virtio-vol'],
    });
    expect(deleteCreatedVolume).toHaveBeenCalledTimes(1);
    expect(deleteCreatedVolume).toHaveBeenCalledWith({
      id: 'iso-vol',
      name: 'vm-alpine',
    });
  });

  it('still ejects the other ISO when one detach fails, and reports the failure', async () => {
    client.nova.servers.volumeAttachments.list.mockResolvedValue({
      volumeAttachments: [
        { volumeId: 'iso-vol', delete_on_termination: true },
        { volumeId: 'virtio-vol', delete_on_termination: true },
      ],
    });
    deleteCreatedVolume.mockResolvedValue(true);
    const action = createAction('shutoff');
    action.store.detachVolume.mockImplementation(({ volumes }) =>
      volumes[0] === 'iso-vol'
        ? Promise.reject(new Error('409'))
        : Promise.resolve({})
    );

    await expect(
      action.ejectIsos({
        volumes: { selectedRowKeys: ['iso-vol', 'virtio-vol'] },
      })
    ).rejects.toThrow('409');
    expect(deleteCreatedVolume).toHaveBeenCalledTimes(1);
    expect(deleteCreatedVolume).toHaveBeenCalledWith({
      id: 'virtio-vol',
      name: 'virtio-win',
    });
  });

  it('counts the eject as done when only the delete fails', async () => {
    client.nova.servers.volumeAttachments.list.mockResolvedValue({
      volumeAttachments: [{ volumeId: 'iso-vol', delete_on_termination: true }],
    });
    // deleteCreatedVolume names the left volume itself and never rejects.
    deleteCreatedVolume.mockResolvedValue(false);
    const action = createAction('shutoff');

    await expect(
      action.ejectIsos({ volumes: { selectedRowKeys: ['iso-vol'] } })
    ).resolves.toBeUndefined();
    expect(deleteCreatedVolume).toHaveBeenCalledWith({
      id: 'iso-vol',
      name: 'vm-alpine',
    });
  });
});
