import globalVolumeStore from 'stores/cinder/volume';
import Notify from 'components/Notify';
import { deleteCreatedVolume } from './deleteCreatedVolume';

jest.mock('stores/cinder/volume', () => ({ deleteWhenReady: jest.fn() }));
jest.mock('components/Notify', () => ({ warn: jest.fn() }));

describe('deleteCreatedVolume (cubecos#2294)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The setup's t() returns nothing; fill the placeholders to read the text.
    global.t.mockImplementation((text, params = {}) =>
      text.replace(/\{(\w+)\}/g, (_, key) => params[key])
    );
  });

  it('deletes the volume and tells the user nothing', async () => {
    globalVolumeStore.deleteWhenReady.mockResolvedValue();
    await expect(
      deleteCreatedVolume({ id: 'vol-1', name: 'vm-virtio-win' })
    ).resolves.toBe(true);
    expect(globalVolumeStore.deleteWhenReady).toHaveBeenCalledWith('vol-1');
    expect(Notify.warn).not.toHaveBeenCalled();
  });

  it("names the volume that is left, with cinder's reason", async () => {
    const err = Object.assign(new Error('400'), {
      response: {
        data: { badRequest: { message: 'Volume has dependent snapshots.' } },
      },
    });
    globalVolumeStore.deleteWhenReady.mockRejectedValue(err);
    await expect(
      deleteCreatedVolume({ id: 'vol-1', name: 'vm-virtio-win' })
    ).resolves.toBe(false);
    expect(Notify.warn).toHaveBeenCalledWith(
      'Volume vm-virtio-win was not deleted. Delete it on the Volumes page.',
      'Volume has dependent snapshots.'
    );
  });
});
