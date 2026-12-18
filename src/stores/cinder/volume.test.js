import httpRequest from 'client/client/request';
import { CinderClient } from 'client/cinder';
import { VolumeStore } from './volume';

// The volume mapper's resources module loads a UI component that reads a
// webpack global; the mapper itself does not need it.
jest.mock('components/ImportStatus', () => () => null);

const attachedTo = (serverId) => [{ server_id: serverId, device: '/dev/vdb' }];
const A = { id: 'volume-a', name: 'vol-a', attachments: attachedTo('vm-a') };
const B = { id: 'volume-b', name: 'vol-b', attachments: attachedTo('vm-b') };

// Mock at the HTTP layer. `list` is what /extension/volumes returns; the
// tests that pass [B, A] model an API that ignored the `uuid` filter.
const mockHttp = (list) => {
  // Tests have no keystone catalog; enable the cinder client.
  jest.spyOn(CinderClient.prototype, 'enable', 'get').mockReturnValue(true);
  return jest.spyOn(httpRequest.request, 'get').mockImplementation((url) => {
    if (url.endsWith('extension/volumes')) {
      return Promise.resolve({ volumes: list, count: list.length });
    }
    const match = url.match(/volumes\/([^/]+)$/);
    if (match) {
      return Promise.resolve({ volume: { id: match[1], name: 'shown' } });
    }
    return Promise.reject(new Error(`unexpected GET ${url}`));
  });
};

describe('VolumeStore detail, through the real request path', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('binds the opened volume and its attachments, not the first row', async () => {
    mockHttp([B, A]);
    const detail = await new VolumeStore().fetchDetail({ id: A.id });
    expect(detail.itemInList.id).toBe(A.id);
    expect(detail.attachmentsContrib).toEqual(A.attachments);
  });

  it('binds nothing, without throwing, when the list does not hold it', async () => {
    mockHttp([B]);
    const detail = await new VolumeStore().fetchDetail({ id: A.id });
    expect(detail.id).toBe(A.id);
    expect(detail.itemInList).toBeUndefined();
    expect(detail.attachmentsContrib).toBeUndefined();
  });

  it('binds by id even if the rows were not narrowed to the uuid', async () => {
    mockHttp([]);
    jest.spyOn(VolumeStore.prototype, 'fetchList').mockResolvedValue([B, A]);
    const detail = await new VolumeStore().fetchDetail({ id: A.id });
    expect(detail.itemInList.id).toBe(A.id);
    expect(detail.attachmentsContrib).toEqual(A.attachments);
  });
});

describe('VolumeStore.waitForStatus (cubecos#2294)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Each poll returns the next status in the list.
  const polls = (...statuses) =>
    jest
      .spyOn(VolumeStore.prototype, 'pureFetchDetail')
      .mockImplementation(() => Promise.resolve({ status: statuses.shift() }));

  it('returns the volume once it reaches the status', async () => {
    const fetch = polls('creating', 'available');
    const volume = await new VolumeStore().waitForStatus(
      'vol-1',
      'available',
      5,
      0
    );
    expect(volume.status).toBe('available');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('stops polling at an error status', async () => {
    const fetch = polls('creating', 'error', 'available');
    await expect(
      new VolumeStore().waitForStatus('vol-1', 'available', 5, 0)
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives up after the given number of tries', async () => {
    const fetch = polls('creating', 'creating', 'creating', 'available');
    await expect(
      new VolumeStore().waitForStatus('vol-1', 'available', 3, 0)
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('VolumeStore.deleteWhenReady (cubecos#2294)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Each poll answers with the next entry: a status, or an error to throw.
  const polls = (...answers) =>
    jest
      .spyOn(VolumeStore.prototype, 'pureFetchDetail')
      .mockImplementation(() => {
        const next = answers.shift();
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve({ status: next });
      });
  const mockDelete = () => {
    const del = jest.fn().mockResolvedValue({});
    jest
      .spyOn(VolumeStore.prototype, 'client', 'get')
      .mockReturnValue({ delete: del });
    return del;
  };
  const notFound = () =>
    Object.assign(new Error('404'), { response: { status: 404 } });

  it('waits until the volume can be deleted, then deletes it', async () => {
    const fetch = polls('creating', 'downloading', 'available');
    const del = mockDelete();
    await new VolumeStore().deleteWhenReady('vol-1', 5, 0);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(del).toHaveBeenCalledWith('vol-1');
  });

  it('deletes a volume in an error status', async () => {
    polls('error');
    const del = mockDelete();
    await new VolumeStore().deleteWhenReady('vol-1', 5, 0);
    expect(del).toHaveBeenCalledWith('vol-1');
  });

  it('tries again after a failed status request', async () => {
    polls(new Error('502'), 'available');
    const del = mockDelete();
    await new VolumeStore().deleteWhenReady('vol-1', 5, 0);
    expect(del).toHaveBeenCalledWith('vol-1');
  });

  it('treats a volume that is gone as deleted', async () => {
    polls(notFound());
    const del = mockDelete();
    await new VolumeStore().deleteWhenReady('vol-1', 5, 0);
    expect(del).not.toHaveBeenCalled();
  });

  it('rejects when the volume never becomes deletable', async () => {
    polls('downloading', 'downloading', 'downloading');
    const del = mockDelete();
    await expect(
      new VolumeStore().deleteWhenReady('vol-1', 3, 0)
    ).rejects.toThrow();
    expect(del).not.toHaveBeenCalled();
  });
});
