import { Login } from './index';

jest.mock('components/SimpleForm', () => () => null);
jest.mock('src/components/cube/CubeInput', () => () => null);
jest.mock('src/components/cube/CubePasswordInput', () => () => null);
jest.mock('src/components/cube/CubeSelect', () => () => null);
jest.mock('stores/skyline/skyline', () => ({
  // skyline-apiserver answers 401 on the domain list before a login
  fetchDomainList: jest.fn().mockRejectedValue(new Error('401')),
  fetchUserDefaultDomain: jest.fn().mockResolvedValue(),
  regions: ['RegionOne'],
  sso: {},
  userDefaultDomain: 'Default',
}));

const createLogin = () => new Login({ rootStore: {} });

describe('Login domain', () => {
  it('starts with the domain the server is configured with', () => {
    expect(createLogin().defaultValue.domain).toBe('Default');
  });

  it('is a text field, so another domain can be typed', () => {
    const item = createLogin().formItems.find((it) => it.name === 'domain');
    expect(item.required).toBe(true);
    expect(item.render().props.options).toBeUndefined();
  });

  it('does not ask for the domain list', async () => {
    const login = createLogin();
    await login.getUserDefaultDomain();
    expect(login.store.fetchUserDefaultDomain).toHaveBeenCalled();
    expect(login.store.fetchDomainList).not.toHaveBeenCalled();
  });
});
