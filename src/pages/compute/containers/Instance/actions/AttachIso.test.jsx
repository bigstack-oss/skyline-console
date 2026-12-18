import globalVolumeStore from 'stores/cinder/volume';
import globalServerStore from 'stores/nova/instance';
import { AttachIso } from './AttachIso';
import { deleteCreatedVolume } from './deleteCreatedVolume';

// The Action base pulls in webpack-only imports (loader syntax, images) that
// jest cannot load. The mount logic below needs none of them.
jest.mock('containers/Action', () => ({
  ModalAction: function ModalAction() {},
}));
jest.mock('stores/nova/instance', () => ({ attachVolume: jest.fn() }));
jest.mock('stores/cinder/volume', () => ({
  create: jest.fn(),
  waitForStatus: jest.fn(),
  operation: jest.fn(),
}));
jest.mock('stores/glance/image', () => ({
  ImageStore: function ImageStore() {},
}));
jest.mock('stores/root', () => ({ checkEndpoint: () => true }));
jest.mock('resources/nova/instance', () => ({
  isActiveOrShutOff: (it) => ['active', 'shutoff'].includes(it.status),
  isIronicInstance: (it) => !!it.ironic,
  isNotLocked: (it) => !it.locked,
  isShutOff: (it) => it.status === 'shutoff',
}));
jest.mock('./deleteCreatedVolume', () => ({ deleteCreatedVolume: jest.fn() }));
jest.mock('resources/glance/image', () => ({ canMountIso: () => true }));

const GiB = 1024 * 1024 * 1024;
const iso = { id: 'iso-1', name: 'virtio-win', size: 0.7 * GiB, min_disk: 0 };

const createAction = (status = 'shutoff') => {
  const action = Object.create(AttachIso.prototype);
  action.item = { id: 'server-1', name: 'vm', status };
  return action;
};

const submit = (action) =>
  action.attachIso({
    iso: { selectedRowKeys: ['iso-1'], selectedRows: [iso] },
  });

describe('AttachIso (cubecos#2294)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    globalVolumeStore.create.mockResolvedValue({ volume: { id: 'vol-1' } });
    globalVolumeStore.waitForStatus.mockResolvedValue({});
    globalVolumeStore.operation.mockResolvedValue({});
    deleteCreatedVolume.mockResolvedValue(true);
  });

  it('is not offered on a bare metal instance', async () => {
    await expect(AttachIso.allowed({ status: 'shutoff' }, {})).resolves.toBe(
      true
    );
    await expect(
      AttachIso.allowed({ status: 'shutoff', ironic: true }, {})
    ).resolves.toBe(false);
  });

  it('blocks the submit until the instance is shut off', () => {
    expect(AttachIso.disableSubmit({ item: { status: 'active' } })).toBe(true);
    expect(AttachIso.disableSubmit({ item: { status: 'shutoff' } })).toBe(
      false
    );
  });

  it('makes a read-only volume from the ISO and attaches it as a CD-ROM', async () => {
    globalServerStore.attachVolume.mockResolvedValue({});
    await submit(createAction());

    expect(globalVolumeStore.create).toHaveBeenCalledWith({
      name: 'vm-virtio-win',
      size: 1,
      imageRef: 'iso-1',
    });
    expect(globalVolumeStore.operation).toHaveBeenCalledWith(
      'vol-1',
      { readonly: true },
      'os-update_readonly_flag'
    );
    expect(globalServerStore.attachVolume).toHaveBeenCalledWith({
      id: 'server-1',
      body: {
        volumeAttachment: {
          volumeId: 'vol-1',
          device_type: 'cdrom',
          delete_on_termination: true,
        },
      },
    });
    expect(deleteCreatedVolume).not.toHaveBeenCalled();
  });

  it('deletes the volume when nova refuses the attach', async () => {
    globalServerStore.attachVolume.mockRejectedValue(new Error('409'));
    await expect(submit(createAction())).rejects.toThrow('409');
    expect(deleteCreatedVolume).toHaveBeenCalledWith({ id: 'vol-1' });
  });

  it('deletes the volume when it is not ready in time, and reports the timeout', async () => {
    globalVolumeStore.waitForStatus.mockRejectedValue(new Error('timeout'));
    await expect(submit(createAction())).rejects.toThrow('timeout');
    expect(globalServerStore.attachVolume).not.toHaveBeenCalled();
    expect(deleteCreatedVolume).toHaveBeenCalledWith({ id: 'vol-1' });
  });
});
