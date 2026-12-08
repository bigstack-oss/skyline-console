import { isIsoVolume } from './volume';

// The module loads a UI component that reads a webpack global; isIsoVolume
// does not need it.
jest.mock('components/ImportStatus', () => () => null);

describe('isIsoVolume (cubecos#2294)', () => {
  it('is true for a volume made from an ISO, inside origin_data', () => {
    expect(
      isIsoVolume({
        origin_data: { volume_image_metadata: { disk_format: 'iso' } },
      })
    ).toBe(true);
  });

  it('is true for a volume made from an ISO, at the top level', () => {
    expect(isIsoVolume({ volume_image_metadata: { disk_format: 'iso' } })).toBe(
      true
    );
  });

  it('is false for a volume made from a disk image', () => {
    expect(
      isIsoVolume({
        origin_data: { volume_image_metadata: { disk_format: 'qcow2' } },
      })
    ).toBe(false);
  });

  it('is false for a blank volume', () => {
    expect(isIsoVolume({ origin_data: {} })).toBe(false);
    expect(isIsoVolume({})).toBe(false);
  });
});
