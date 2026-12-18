import { BaseStep } from './index';

// The form base and the stores pull in webpack-only imports that jest cannot
// load. The image handling below needs none of them.
jest.mock('components/Form', () => function Base() {});
jest.mock('components/FormItem/InstanceVolume', () => () => null);
jest.mock('../../../components/FlavorSelectTable', () => () => null);
jest.mock('stores/nova/instance', () => ({}));
jest.mock('stores/glance/image', () => ({}));
jest.mock('stores/glance/instance-snapshot', () => ({}));
jest.mock('stores/cinder/volume-type', () => ({}));
jest.mock('stores/nova/zone', () => ({}));
jest.mock('stores/cinder/volume', () => ({
  VolumeStore: function VolumeStore() {},
}));
jest.mock('resources/cinder/volume', () => ({}));
jest.mock('resources/cinder/snapshot', () => ({}));

const isoA = { id: 'iso-a', disk_format: 'iso' };
const isoB = { id: 'iso-b', disk_format: 'iso' };
const qcow2 = { id: 'img-1', disk_format: 'qcow2' };
const picked = (image) => ({
  selectedRowKeys: [image.id],
  selectedRows: [image],
});

describe('BaseStep images (cubecos#2294)', () => {
  const createStep = (locationParams = {}) => {
    const step = Object.create(BaseStep.prototype);
    Object.defineProperty(step, 'locationParams', { value: locationParams });
    Object.defineProperty(step, 'hasAdminRole', { value: false });
    step.imageStore = { fetchDetail: jest.fn(), fetchList: jest.fn() };
    return step;
  };

  it('loads the image list for the Second ISO when started from an ISO', async () => {
    const step = createStep({ image: 'iso-a' });
    step.imageStore.fetchDetail.mockResolvedValue(isoA);
    await step.getImages();
    expect(step.imageStore.fetchDetail).toHaveBeenCalledWith({ id: 'iso-a' });
    expect(step.imageStore.fetchList).toHaveBeenCalledWith({
      all_projects: false,
    });
  });

  it('loads only that image when started from a non-ISO image', async () => {
    const step = createStep({ image: 'img-1' });
    step.imageStore.fetchDetail.mockResolvedValue(qcow2);
    await step.getImages();
    expect(step.imageStore.fetchList).not.toHaveBeenCalled();
  });
});

describe('BaseStep main image change (cubecos#2294)', () => {
  // onImageChange is an instance field: build an instance (the base is mocked).
  const createStep = (extraIso) => {
    const step = new BaseStep({});
    step.formRef = {
      current: {
        getFieldValue: (name) => (name === 'extraIso' ? extraIso : undefined),
      },
    };
    step.updateFormValue = jest.fn();
    step.updateContext = jest.fn();
    step.setState = jest.fn();
    return step;
  };
  const empty = { selectedRowKeys: [], selectedRows: [] };

  it('clears a Second ISO that becomes the main image', () => {
    const step = createStep(picked(isoB));
    step.onImageChange(picked(isoB));
    expect(step.updateFormValue).toHaveBeenCalledWith('extraIso', empty);
    expect(step.updateContext).toHaveBeenCalledTimes(1);
    expect(step.updateContext).toHaveBeenCalledWith({
      image: picked(isoB),
      extraIso: empty,
      bootFromVolume: true,
    });
  });

  it('keeps a different Second ISO', () => {
    const step = createStep(picked(isoB));
    step.onImageChange(picked(isoA));
    expect(step.updateFormValue).not.toHaveBeenCalledWith(
      'extraIso',
      expect.anything()
    );
    expect(step.updateContext).toHaveBeenCalledWith({
      image: picked(isoA),
      bootFromVolume: true,
    });
  });

  it('leaves boot from volume alone for a non-ISO image', () => {
    const step = createStep(undefined);
    step.onImageChange(picked(qcow2));
    expect(step.updateFormValue).not.toHaveBeenCalled();
    expect(step.updateContext).toHaveBeenCalledWith({ image: picked(qcow2) });
  });
});
