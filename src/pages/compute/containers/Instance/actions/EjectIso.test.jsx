import client from 'client';
import globalVolumeStore from 'stores/cinder/volume';
import { EjectIso } from './EjectIso';

// The Action base pulls in webpack-only imports (loader syntax, images) that
// jest cannot load. The eject logic below needs none of them.
jest.mock('containers/Action', () => ({
  ModalAction: function ModalAction() {},
}));
jest.mock('client', () => ({
  nova: { servers: { volumeAttachments: { list: jest.fn() } } },
}));
jest.mock('stores/cinder/volume', () => ({
  waitForStatus: jest.fn(),
  delete: jest.fn(),
}));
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
  origin_data: { volume_image_metadata: { disk_format: 'iso' } },
};
const virtioVolume = {
  id: 'virtio-vol',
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
    globalVolumeStore.waitForStatus.mockResolvedValue({});
    globalVolumeStore.delete.mockResolvedValue({});
    const action = createAction('shutoff');

    await action.ejectIsos({
      volumes: { selectedRowKeys: ['iso-vol', 'virtio-vol'] },
    });

    expect(action.store.detachVolume).toHaveBeenCalledWith({
      id: 'server-1',
      volumes: ['iso-vol', 'virtio-vol'],
    });
    expect(globalVolumeStore.waitForStatus).toHaveBeenCalledWith(
      'iso-vol',
      'available'
    );
    expect(globalVolumeStore.delete).toHaveBeenCalledTimes(1);
    expect(globalVolumeStore.delete).toHaveBeenCalledWith({ id: 'iso-vol' });
  });

  it('deletes nothing when the detach fails', async () => {
    client.nova.servers.volumeAttachments.list.mockResolvedValue({
      volumeAttachments: [{ volumeId: 'iso-vol', delete_on_termination: true }],
    });
    const action = createAction('shutoff');
    action.store.detachVolume.mockRejectedValue(new Error('409'));

    await expect(
      action.ejectIsos({ volumes: { selectedRowKeys: ['iso-vol'] } })
    ).rejects.toThrow('409');
    expect(globalVolumeStore.delete).not.toHaveBeenCalled();
  });
});
