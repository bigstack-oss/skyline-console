// Copyright 2026 Bigstack
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import React from 'react';
import { inject, observer } from 'mobx-react';
import client from 'client';
import { PortStore } from 'stores/neutron/port';
import { ModalAction } from 'containers/Action';
import Notify from 'components/Notify';
import {
  isActiveOrShutOff,
  isNotLocked,
  isNotDeleting,
  isIronicInstance,
} from 'resources/nova/instance';
import { cloneApi } from 'src/apis/cloneApi';

const pollInterval = 3000;
const maxPollFailures = 5;
// The API waits up to an hour for each disk and 30 minutes for the boot.
const maxPollTime = 2 * 60 * 60 * 1000;

const sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// The network of each of the instance's NICs, in NIC order. Nova lists
// addresses in NIC order; a NIC without an address is matched by its port only.
export const sourceNicNetworks = (addresses = {}, ports = []) => {
  const nics = [];
  const add = (port) => {
    if (port && !nics.includes(port)) {
      nics.push(port);
    }
  };
  Object.values(addresses)
    .flat()
    .forEach((address) => {
      const mac = address['OS-EXT-IPS-MAC:mac_addr'];
      add(ports.find((it) => it.mac_address === mac));
    });
  ports.forEach(add);
  return nics.map((it) => it.network_id);
};

// The networks to send: the source's NICs, two on a network included, while
// the picked networks are still the source's; otherwise the picked ones.
export const cloneNetworks = (picked = [], sourceNics = []) => {
  const source = new Set(sourceNics);
  const unchanged =
    picked.length === source.size && picked.every((id) => source.has(id));
  return unchanged ? sourceNics : picked;
};

const errorMessage = (err) => {
  const { data } = (err && err.response) || {};
  return (data && data.msg) || (err && err.message) || '';
};

// watchClone follows a clone task until it ends and tells the user how it
// ended. It keeps going after the dialog closes.
export const watchClone = async (id, name, wait = sleep) => {
  let failures = 0;
  for (let waited = 0; ; waited += pollInterval) {
    if (waited >= maxPollTime) {
      Notify.error(
        t('Unable to follow the clone {name}.', { name }),
        t('It has not finished in {hours} hours. Check the instance list.', {
          hours: maxPollTime / 3600000,
        })
      );
      return null;
    }
    // eslint-disable-next-line no-await-in-loop
    await wait(pollInterval);
    let task;
    try {
      // eslint-disable-next-line no-await-in-loop
      task = await cloneApi.getClone(id);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures >= maxPollFailures) {
        Notify.error(
          t('Unable to follow the clone {name}.', { name }),
          errorMessage(err)
        );
        return null;
      }
      // eslint-disable-next-line no-continue
      continue;
    }
    if (task.state === 'succeeded') {
      Notify.success(t('Instance {name} is cloned.', { name }));
      if (task.cleanupError) {
        Notify.warn(
          t('Temporary resources of the clone {name} are left.', { name }),
          task.cleanupError
        );
      }
      return task;
    }
    if (task.state === 'failed') {
      const detail = [task.error, task.cleanupError].filter(Boolean);
      Notify.error(
        t('Unable to clone instance {name}.', { name }),
        detail.join('\n')
      );
      return task;
    }
  }
};

export class Clone extends ModalAction {
  static id = 'clone-instance';

  static title = t('Clone Instance');

  static buttonText = t('Clone');

  init() {
    this.fetchNetworks();
  }

  get name() {
    return t('clone instance');
  }

  static get modalSize() {
    return 'large';
  }

  getModalSize() {
    return 'large';
  }

  // The dialog reports the result itself: the request only starts the clone.
  get showNotice() {
    return false;
  }

  get tips() {
    return (
      <>
        {t(
          'The clone gets no IP address. Assign a fixed or floating IP after it is created.'
        )}
        <br />
        {t(
          'A running instance is copied crash-consistent, unless its guest agent quiesces it.'
        )}
      </>
    );
  }

  // The source's networks become the default once its ports are read. The
  // rows carry nova's addresses only in origin_data.
  async fetchNetworks() {
    let ports = [];
    try {
      ports = await new PortStore().fetchList({ device_id: this.item.id });
    } catch (err) {
      // Without the source's ports the networks start unpicked.
      return;
    }
    const { addresses } = this.item.origin_data || this.item;
    this.sourceNics = sourceNicNetworks(addresses, ports);
    const rows = await this.fetchSourceNetworks([...new Set(this.sourceNics)]);
    const network = {
      selectedRowKeys: rows.map((it) => it.id),
      selectedRows: rows,
    };
    this.setState({ network });
    // A pick the user made while the ports loaded is kept.
    const form = this.formRef.current;
    const picked = form && form.getFieldValue('network');
    if (form && !(picked && picked.selectedRowKeys?.length)) {
      form.setFieldsValue({ network });
    }
  }

  // The rows the network table shows as selected. A network the table does
  // not let the user pick, one without a subnet, is left out; one that
  // cannot be read is kept, named by its id.
  async fetchSourceNetworks(ids) {
    const rows = await Promise.all(
      ids.map((id) =>
        client.neutron.networks
          .show(id)
          .then(({ network }) => network)
          .catch(() => ({ id, name: id }))
      )
    );
    return rows
      .filter((it) => !Array.isArray(it.subnets) || it.subnets.length > 0)
      .map(({ id, name }) => ({ id, key: id, name }));
  }

  get defaultValue() {
    const { name } = this.item;
    const { network } = this.state;
    return {
      instance: name,
      name: `${name}-clone`,
      ...(network ? { network } : {}),
    };
  }

  static policy = 'os_compute_api:servers:create_image';

  static allowed = (item, containerProps) => {
    const { isAdminPage = false } = containerProps;
    return Promise.resolve(
      !isAdminPage &&
        isActiveOrShutOff(item) &&
        isNotLocked(item) &&
        isNotDeleting(item) &&
        !isIronicInstance(item)
    );
  };

  disabledNetwork = (it) => !it.subnets || it.subnets.length === 0;

  get formItems() {
    return [
      {
        name: 'instance',
        label: t('Instance'),
        type: 'label',
        iconType: 'instance',
      },
      {
        name: 'name',
        label: t('Name'),
        type: 'input-name',
        required: true,
      },
      {
        name: 'network',
        label: t('Networks'),
        type: 'network-select-table',
        showExternal: true,
        isMulti: true,
        required: true,
        disabledFunc: this.disabledNetwork,
      },
    ];
  }

  async startClone(values) {
    const { name, network: { selectedRowKeys: picked = [] } = {} } = values;
    const networks = cloneNetworks(picked, this.sourceNics);
    try {
      const { id } = await cloneApi.createClone(this.item.id, {
        name,
        networks,
      });
      Notify.success(t('Cloning instance {name} started.', { name }));
      watchClone(id, name);
    } catch (err) {
      Notify.error(
        t('Unable to clone instance {name}.', { name }),
        errorMessage(err)
      );
      throw err;
    }
  }

  onSubmit = (values) => this.startClone(values);
}

export default inject('rootStore')(observer(Clone));
