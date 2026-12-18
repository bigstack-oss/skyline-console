import { Create } from './Create';
import { Edit } from './Edit';

// The Action base pulls in webpack-only imports that jest cannot load. The
// name field below needs none of them.
jest.mock('containers/Action', () => ({
  ModalAction: function ModalAction() {},
}));
jest.mock('client', () => ({}));
jest.mock('stores/nova/instance', () => ({
  ServerStore: function ServerStore() {},
}));
jest.mock('stores/watcher/placement-rule', () => ({}));
jest.mock('resources/nova/instance', () => ({
  instanceSelectTablePropsBackend: {},
}));

const nameField = (Action) => {
  const action = new Action({});
  action.state = { hosts: [] };
  action.store = { list: { data: [] } };
  return action.formItems.find((it) => it.name === 'name');
};

describe('placement rule name field (cubecos#2295)', () => {
  it('checks a new name', () => {
    const field = nameField(Create);
    expect(field.type).toBe('input-name');
    expect(field.required).toBe(true);
    expect(field.validator).toBeDefined();
  });

  it('shows the name of an edited rule without checking it', () => {
    const field = nameField(Edit);
    expect(field.type).toBe('label');
    expect(field.required).toBe(false);
    expect(field.validator).toBeUndefined();
  });
});
