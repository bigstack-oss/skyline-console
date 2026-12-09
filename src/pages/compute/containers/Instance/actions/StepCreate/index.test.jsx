import globalVolumeStore from 'stores/cinder/volume';
import { StepCreate } from './index';

// The Action base and the steps pull in webpack-only imports (loader syntax,
// images) that jest cannot load. The request building below needs none of them.
jest.mock('containers/Action', () => ({ StepAction: class StepAction {} }));
jest.mock('./BaseStep', () => () => null);
jest.mock('./NetworkStep', () => () => null);
jest.mock('./SystemStep', () => () => null);
jest.mock('./ConfirmStep', () => () => null);
jest.mock('components/Notify', () => ({}));
jest.mock('resources/cinder/snapshot', () => ({
  getAllDataDisks: ({ dataDisk }) => dataDisk,
}));
jest.mock('stores/cinder/volume', () => ({
  create: jest.fn(),
  waitForStatus: jest.fn(),
  changeBootable: jest.fn(),
  operation: jest.fn(),
  delete: jest.fn(),
}));

const GiB = 1024 * 1024 * 1024;
const iso = { id: 'iso-1', disk_format: 'iso', size: 70254592, min_disk: 0 };
const qcow2 = { id: 'img-1', disk_format: 'qcow2', size: 2 * GiB, min_disk: 0 };

const createStep = () => {
  const step = Object.create(StepCreate.prototype);
  Object.defineProperty(step, 'enableCinder', { value: true });
  step.status = 'success';
  step.store = { create: jest.fn().mockResolvedValue({}) };
  return step;
};

const formValues = (image, extra = {}) => ({
  source: { value: 'image' },
  image: { selectedRowKeys: [image.id], selectedRows: [image] },
  systemDisk: { type: 'ceph', size: 20, deleteType: 1 },
  dataDisk: [],
  bootFromVolume: true,
  firmware: 'bios',
  availableZone: { value: 'nova' },
  flavor: { selectedRowKeys: ['flavor-1'] },
  securityGroup: { selectedRows: [] },
  loginType: { value: 'password' },
  password: 'secret',
  physicalNodeType: { value: 'smart' },
  networks: [],
  name: 'vm',
  count: 1,
  ...extra,
});

describe('StepCreate ISO install (cubecos#2294)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('boots a blank install disk with the ISO as a CD-ROM behind it', () => {
    const { volumes, imageRef } = createStep().getVolumeAndImageData(
      formValues(iso)
    );
    expect(imageRef).toBeNull();
    expect(volumes).toEqual([
      {
        boot_index: 0,
        source_type: 'blank',
        volume_size: 20,
        destination_type: 'volume',
        volume_type: 'ceph',
        device_type: 'disk',
        delete_on_termination: true,
      },
      {
        boot_index: 1,
        uuid: 'iso-1',
        source_type: 'image',
        volume_size: 1,
        destination_type: 'volume',
        volume_type: 'ceph',
        device_type: 'cdrom',
        delete_on_termination: true,
      },
    ]);
  });

  it('keeps data disks as data disks after the install disk and the ISO', () => {
    const values = formValues(iso, {
      dataDisk: [{ value: { type: 'ceph', size: 50, deleteType: 0 } }],
    });
    const { volumes } = createStep().getVolumeAndImageData(values);
    expect(volumes.map((v) => v.device_type)).toEqual([
      'disk',
      'cdrom',
      undefined,
    ]);
    expect(volumes[2]).toMatchObject({ source_type: 'blank', volume_size: 50 });
    expect(volumes[2].boot_index).toBeUndefined();
  });

  it('mounts a second ISO as another CD-ROM that is not booted', () => {
    const virtio = {
      id: 'virtio-1',
      disk_format: 'iso',
      size: 700 * 1024 * 1024,
    };
    const values = formValues(iso, {
      extraIso: { selectedRowKeys: ['virtio-1'], selectedRows: [virtio] },
    });
    const { volumes } = createStep().getVolumeAndImageData(values);
    expect(volumes.map((v) => v.device_type)).toEqual([
      'disk',
      'cdrom',
      'cdrom',
    ]);
    expect(volumes[2]).toEqual({
      uuid: 'virtio-1',
      source_type: 'image',
      volume_size: 1,
      destination_type: 'volume',
      volume_type: 'ceph',
      device_type: 'cdrom',
      delete_on_termination: true,
    });
  });

  it('sends no imageRef for an ISO install', () => {
    const body = createStep().getSubmitData(formValues(iso));
    expect(body.server.imageRef).toBeUndefined();
    expect(body.server.block_device_mapping_v2[0].boot_index).toBe(0);
  });

  it('leaves a non-ISO image as the root volume', () => {
    const { volumes } = createStep().getVolumeAndImageData(formValues(qcow2));
    expect(volumes).toEqual([
      {
        boot_index: 0,
        uuid: 'img-1',
        source_type: 'image',
        volume_size: 20,
        destination_type: 'volume',
        volume_type: 'ceph',
        delete_on_termination: true,
      },
    ]);
  });

  it('refuses a batch UEFI install', () => {
    const step = createStep();
    const body = step.getSubmitData(
      formValues(iso, { firmware: 'uefi', count: 2 })
    );
    expect(body).toBeNull();
    expect(step.uefiBatchError).toBe(true);
  });

  it('boots a UEFI install from a pre-created volume marked for UEFI', async () => {
    globalVolumeStore.create.mockResolvedValue({ volume: { id: 'vol-1' } });
    globalVolumeStore.waitForStatus.mockResolvedValue({});
    const step = createStep();
    const body = step.getSubmitData(formValues(iso, { firmware: 'uefi' }));
    await step.createUefiInstallDisk(body);

    expect(globalVolumeStore.create).toHaveBeenCalledWith({
      name: 'vm-install-disk',
      size: 20,
      volume_type: 'ceph',
    });
    expect(globalVolumeStore.waitForStatus).toHaveBeenCalledWith(
      'vol-1',
      'available'
    );
    expect(globalVolumeStore.changeBootable).toHaveBeenCalledWith('vol-1', {
      bootable: true,
    });
    expect(globalVolumeStore.operation).toHaveBeenCalledWith(
      'vol-1',
      { metadata: { hw_firmware_type: 'uefi' } },
      'os-set_image_metadata'
    );
    const sent = step.store.create.mock.calls[0][0];
    expect(sent.server.block_device_mapping_v2[0]).toEqual({
      boot_index: 0,
      uuid: 'vol-1',
      source_type: 'volume',
      destination_type: 'volume',
      device_type: 'disk',
      delete_on_termination: true,
    });
    expect(sent.server.block_device_mapping_v2[1].device_type).toBe('cdrom');
    expect(globalVolumeStore.delete).not.toHaveBeenCalled();
  });

  it('keeps the form locked while the UEFI install disk is made', async () => {
    globalVolumeStore.create.mockResolvedValue({ volume: { id: 'vol-1' } });
    globalVolumeStore.waitForStatus.mockResolvedValue({});
    const step = createStep();
    step.store.submitting = jest.fn((promise) => promise);
    step.values = formValues(iso, { firmware: 'uefi' });
    await step.createServer(step.getSubmitData(step.values));

    expect(step.store.submitting).toHaveBeenCalledTimes(1);
    expect(globalVolumeStore.create).toHaveBeenCalled();
    expect(step.store.create).toHaveBeenCalled();
  });

  it('deletes the UEFI install disk when the instance is not created', async () => {
    globalVolumeStore.create.mockResolvedValue({ volume: { id: 'vol-1' } });
    globalVolumeStore.waitForStatus.mockResolvedValue({});
    globalVolumeStore.delete.mockResolvedValue({});
    const step = createStep();
    step.store.create.mockRejectedValue(new Error('quota'));
    const body = step.getSubmitData(formValues(iso, { firmware: 'uefi' }));

    await expect(step.createUefiInstallDisk(body)).rejects.toThrow('quota');
    expect(globalVolumeStore.delete).toHaveBeenCalledWith({ id: 'vol-1' });
  });
});
