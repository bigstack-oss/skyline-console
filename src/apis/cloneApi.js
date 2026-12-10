import { cosApiClientV1 } from './cosApi';
import { composeApiUrl } from '../utils/api';

export const cloneApi = {
  /**
   * @param {string} serverId
   * @param {Object} body
   * @param {string} body.name - Name of the clone
   * @param {string[]} body.networks - Network ids of the clone's NICs, in order
   * @returns {Promise<{id: string}>} the clone task
   */
  createClone: async (serverId, body) => {
    const url = await composeApiUrl(`/servers/${serverId}/clones`);
    const response = await cosApiClientV1.post(url, body);
    return response.data.data;
  },
  /**
   * @param {string} id - Clone task id
   * @returns {Promise<Object>} the task: state, step, serverId, error, cleanupError
   */
  getClone: async (id) => {
    const url = await composeApiUrl(`/servers/clones/${id}`);
    const response = await cosApiClientV1.get(url);
    return response.data.data;
  },
};
