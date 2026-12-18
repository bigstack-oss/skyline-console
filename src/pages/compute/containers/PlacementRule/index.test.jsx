import { watcherEndpoint } from 'client/client/constants';
import { PlacementRule } from './index';

// The list base pulls in webpack-only imports that jest cannot load. The
// columns and the endpoint check below need none of them.
jest.mock('containers/List', () => function Base() {});
jest.mock('stores/watcher/placement-rule', () => ({}));
jest.mock('./actions', () => ({}));
jest.mock('client/client/constants', () => ({ watcherEndpoint: jest.fn() }));

describe('PlacementRule page (cubecos#2295)', () => {
  it('exports the instances column as text', () => {
    const page = new PlacementRule({});
    const column = page.getColumns().find((it) => it.dataIndex === 'members');
    const members = [
      { id: 'vm-a', name: 'a', host: 'cc1' },
      { id: 'vm-b', name: 'b' },
    ];
    expect(column.stringify(members)).toBe('a · cc1\nb · -');
  });

  it('reports a missing watcher endpoint instead of loading', () => {
    const page = Object.create(PlacementRule.prototype);
    watcherEndpoint.mockReturnValue(undefined);
    expect(page.checkEndpoint).toBe(true);
    expect(page.endpoint).toBeUndefined();
    watcherEndpoint.mockReturnValue('http://watcher:9322');
    expect(page.endpoint).toBe('http://watcher:9322');
  });
});
