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

import { inject, observer } from 'mobx-react';
import client from 'client';
import globalServerStore from 'stores/nova/instance';
import globalRootStore from 'stores/root';
import { InstanceVolumeStore } from 'stores/nova/instance-volume';
import { ModalAction } from 'containers/Action';
import {
  isActiveOrShutOff,
  isIronicInstance,
  isNotLocked,
  isShutOff,
} from 'resources/nova/instance';
import { isIsoVolume } from 'resources/cinder/volume';
import { deleteCreatedVolume } from './deleteCreatedVolume';

// libvirt cannot detach a SATA CD-ROM from a running domain: nova accepts the
// request, the domain keeps the disk, and the instance and its volume no
// longer agree. So an ISO is only ejected from a shut-off instance.
export class EjectIso extends ModalAction {
  static id = 'eject-iso';

  static title = t('Eject ISO');

  init() {
    this.store = globalServerStore;
    this.volumeStore = new InstanceVolumeStore();
    this.volumeStore.fetchList({ serverId: this.item.id });
  }

  get name() {
    return t('Eject ISO');
  }

  static policy = 'os_compute_api:os-volumes-attachments:delete';

  // The list page's items carry nova's attachments only in origin_data.
  static allowed = (item, containerProps) => {
    const { isAdminPage } = containerProps;
    const attached =
      item.volumes_attached ||
      item.origin_data?.['os-extended-volumes:volumes_attached'] ||
      [];
    return Promise.resolve(
      globalRootStore.checkEndpoint('cinder') &&
        !isAdminPage &&
        isActiveOrShutOff(item) &&
        isNotLocked(item) &&
        !isIronicInstance(item) &&
        attached.length > 0
    );
  };

  get isoVolumes() {
    return (this.volumeStore.list.data || []).filter(isIsoVolume);
  }

  get tips() {
    if (isShutOff(this.item)) {
      return '';
    }
    return t(
      'Shut the instance off first: an ISO cannot be ejected while the instance is running.'
    );
  }

  // Read by the table's action button, which renders the modal's OK button.
  static disableSubmit = ({ item }) => !isShutOff(item);

  get defaultValue() {
    return { instance: this.item.name };
  }

  get formItems() {
    return [
      {
        name: 'instance',
        label: t('Instance'),
        type: 'label',
        iconType: 'instance',
      },
      {
        name: 'volumes',
        label: t('ISO'),
        type: 'select-table',
        required: true,
        isMulti: true,
        data: this.isoVolumes,
        isLoading: this.volumeStore.list.isLoading,
        columns: [
          {
            title: t('Image'),
            dataIndex: 'image_name',
            render: (_, record) =>
              record.origin_data?.volume_image_metadata?.image_name || '-',
          },
          {
            title: t('Device'),
            dataIndex: 'device',
            render: (_, record) => record.attachments?.[0]?.device || '-',
          },
          {
            title: t('Size'),
            dataIndex: 'size',
            unit: 'GiB',
          },
        ],
      },
    ];
  }

  onSubmit = (values) => this.ejectIsos(values);

  // A CD-ROM volume nova created for the instance goes with it: it is deleted
  // once detached. One attached from elsewhere is only detached. Each ISO is
  // ejected on its own: a failed detach is the action's error, and a volume
  // that is detached but not deleted is reported by name.
  async ejectIsos(values) {
    const { id } = this.item;
    const { selectedRowKeys = [] } = values.volumes || {};
    const { volumeAttachments = [] } =
      await client.nova.servers.volumeAttachments.list(id);
    const owned = volumeAttachments
      .filter((it) => it.delete_on_termination)
      .map((it) => it.volumeId);
    const ejectOne = async (volumeId) => {
      await this.store.detachVolume({ id, volumes: [volumeId] });
      if (owned.includes(volumeId)) {
        const volume = this.isoVolumes.find((it) => it.id === volumeId);
        await deleteCreatedVolume({ id: volumeId, name: volume?.name });
      }
    };
    const results = await Promise.allSettled(selectedRowKeys.map(ejectOne));
    const failed = results.find((it) => it.status === 'rejected');
    if (failed) {
      throw failed.reason;
    }
  }
}

export default inject('rootStore')(observer(EjectIso));
