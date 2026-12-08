import { canMountIso } from './image';

jest.mock('components/ImageType', () => () => null);
jest.mock('stores/root', () => ({ projectId: 'project-1' }));

const iso = (extra) => ({
  disk_format: 'iso',
  status: 'active',
  owner: 'project-1',
  visibility: 'private',
  ...extra,
});

describe('canMountIso (cubecos#2294)', () => {
  it("allows the project's own ISO, whatever its visibility", () => {
    expect(canMountIso(iso())).toBe(true);
    expect(canMountIso(iso({ visibility: 'shared' }))).toBe(true);
  });

  it("allows another project's public ISO", () => {
    expect(canMountIso(iso({ owner: 'project-2', visibility: 'public' }))).toBe(
      true
    );
  });

  it("refuses another project's shared, community or private ISO", () => {
    ['shared', 'community', 'private'].forEach((visibility) => {
      expect(canMountIso(iso({ owner: 'project-2', visibility }))).toBe(false);
    });
  });

  it('refuses a non-ISO image and an ISO that is not active', () => {
    expect(canMountIso(iso({ disk_format: 'qcow2' }))).toBe(false);
    expect(canMountIso(iso({ status: 'queued' }))).toBe(false);
  });
});
