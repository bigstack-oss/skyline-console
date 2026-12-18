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
import globalVolumeStore from 'stores/cinder/volume';
import globalServerStore from 'stores/nova/instance';
import globalRootStore from 'stores/root';
import { ImageStore } from 'stores/glance/image';
import { ModalAction } from 'containers/Action';
import {
  isActiveOrShutOff,
  isIronicInstance,
  isNotLocked,
  isShutOff,
} from 'resources/nova/instance';
import { canMountIso } from 'resources/glance/image';
import { deleteCreatedVolume } from './deleteCreatedVolume';

// Mounting an ISO makes a read-only volume from it and attaches that as a
// CD-ROM. A CD-ROM goes on the SATA bus, which libvirt cannot hot-plug, so
// nova only attaches one to a shut-off instance.
export class AttachIso extends ModalAction {
  static id = 'attach-iso';

  static title = t('Mount ISO');

  init() {
    this.imageStore = new ImageStore();
    this.imageStore.fetchList({ all_projects: this.hasAdminRole });
  }

  get name() {
    return t('Mount ISO');
  }

  static policy = 'os_compute_api:os-volumes-attachments:create';

  static allowed = (item, containerProps) => {
    const { isAdminPage } = containerProps;
    return Promise.resolve(
      globalRootStore.checkEndpoint('cinder') &&
        !isAdminPage &&
        isActiveOrShutOff(item) &&
        isNotLocked(item) &&
        !isIronicInstance(item)
    );
  };

  // Read by the table's action button, which renders the modal's OK button.
  static disableSubmit = ({ item }) => !isShutOff(item);

  get isos() {
    return (this.imageStore.list.data || []).filter(canMountIso);
  }

  get tips() {
    if (isShutOff(this.item)) {
      return '';
    }
    return t(
      'Shut the instance off first: an ISO can only be mounted while the instance is shut off.'
    );
  }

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
        name: 'iso',
        label: t('ISO'),
        type: 'select-table',
        required: true,
        isMulti: false,
        data: this.isos,
        isLoading: this.imageStore.list.isLoading,
        filterParams: [
          {
            label: t('Name'),
            name: 'name',
          },
        ],
        columns: [
          {
            title: t('Name'),
            dataIndex: 'name',
          },
          {
            title: t('Size'),
            dataIndex: 'size',
            valueRender: 'formatSize',
          },
        ],
      },
    ];
  }

  onSubmit = (values) => this.attachIso(values);

  // The volume is the instance's own: it is deleted with the instance, or by
  // Eject ISO. If it cannot be attached, it is deleted here.
  async attachIso(values) {
    const { id, name } = this.item;
    const iso = values.iso.selectedRows[0];
    const { min_disk = 0, size = 0 } = iso;
    const { volume } = await globalVolumeStore.create({
      name: `${name}-${iso.name}`,
      size: Math.max(min_disk, Math.ceil(size / 1024 / 1024 / 1024), 1),
      imageRef: iso.id,
    });
    try {
      await globalVolumeStore.waitForStatus(volume.id, 'available', 300);
      await globalVolumeStore.operation(
        volume.id,
        { readonly: true },
        'os-update_readonly_flag'
      );
      return await globalServerStore.attachVolume({
        id,
        body: {
          volumeAttachment: {
            volumeId: volume.id,
            device_type: 'cdrom',
            delete_on_termination: true,
          },
        },
      });
    } catch (e) {
      // Not awaited: the volume may still be downloading the ISO, and the
      // user sees why the mount failed while it is deleted.
      deleteCreatedVolume(volume);
      throw e;
    }
  }
}

export default inject('rootStore')(observer(AttachIso));
