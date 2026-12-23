// Copyright 2021 99cloud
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
import { observer, inject } from 'mobx-react';
import { reaction } from 'mobx';
import ImageType from 'components/ImageType';
import Base from 'containers/List';
import Notify from 'components/Notify';
import {
  instanceStatus,
  transitionStatus,
  instanceStatusFilter,
  lockRender,
  isIronicInstance,
} from 'resources/nova/instance';
import globalServerStore, { ServerStore } from 'stores/nova/instance';
import { ServerGroupInstanceStore } from 'stores/skyline/server-group-instance';
import { CubeCopyButton } from 'components/cube/CubeCopyButton/CubeCopyButton';
import { Tooltip } from 'antd';
import { Link } from 'react-router-dom';
import {
  fetchInstanceUsage,
  getDiskUsage,
} from 'resources/prometheus/instanceUsage';
import UsageBar from 'components/UsageBar';
import actionConfigs from './actions';
import styles from './instance-table.less';

const PlainTag = (props) => {
  const { children } = props;

  // Copied from `SimpleTag`
  const shouldTruncate = children?.length > 20;
  const text = shouldTruncate ? `${children?.slice?.(0, 20)}...` : children;

  const tagElement = <span className={styles['plain-tag']}>{text}</span>;

  if (shouldTruncate) {
    return <Tooltip title={children}>{tagElement}</Tooltip>;
  }

  return tagElement;
};

export class Instance extends Base {
  // Usage is not part of the Nova response, so it is fetched once from
  // Prometheus and looked up per row rather than requested per instance. A
  // plain field rather than an observable: no other page container in this
  // codebase uses mobx decorators, and one fetch needs no finer reactivity.
  usage = { cpu: {}, memory: {}, disk: {} };

  componentDidMount() {
    super.componentDidMount();
    fetchInstanceUsage().then((usage) => {
      this.usage = usage;
      this.forceUpdate();
    });
    this.watchVerifyResize();
  }

  // One column, three stacked gauges: the table is already wide, and the three
  // readings are read together rather than compared across rows.
  renderUsage(row) {
    const disk = getDiskUsage(this.usage, row.id);
    return (
      <div className={styles['usage-stack']}>
        <UsageBar label={t('CPU')} value={(this.usage.cpu || {})[row.id]} />
        <UsageBar label={t('MEM')} value={(this.usage.memory || {})[row.id]} />
        <UsageBar
          label={t('DISK')}
          value={disk.value}
          blockLevel={disk.blockLevel}
          tip={
            // eslint-disable-next-line no-nested-ternary
            disk.value === undefined
              ? t(
                  'No usage reported. The storage backend does not report per-disk allocation, and the instance has no qemu-guest-agent answering.'
                )
              : disk.blockLevel
              ? t(
                  'Allocated block storage, not filesystem usage: blocks stay allocated after being written, so this reads high and does not fall when files are deleted. Install qemu-guest-agent in the instance to report actual filesystem usage.'
                )
              : null
          }
        />
      </div>
    );
  }

  notifiedInstances = new Set();

  init() {
    if (!this.inDetailPage) {
      this.store = globalServerStore;
    } else if (this.inServerGroupDetailPage) {
      this.store = new ServerGroupInstanceStore();
    } else {
      this.store = new ServerStore();
    }
    this.downloadStore = new ServerStore();
  }

  get policy() {
    if (this.isAdminPage) {
      return 'os_compute_api:servers:index:get_all_tenants';
    }
    return 'os_compute_api:servers:index';
  }

  get name() {
    return t('instances');
  }

  get inServerGroupDetailPage() {
    if (!this.inDetailPage) {
      return false;
    }
    return this.path.includes('server-group');
  }

  get inHostDetailPage() {
    if (!this.inDetailPage) {
      return false;
    }
    return this.path.includes('hypervisors');
  }

  get inFlavorDetailPage() {
    if (!this.inDetailPage) {
      return false;
    }
    return this.path.includes('flavor');
  }

  get isFilterByBackend() {
    return !this.inServerGroupDetailPage;
  }

  get isSortByBackend() {
    return this.isFilterByBackend;
  }

  get transitionStatusList() {
    return Object.keys(transitionStatus);
  }

  get adminPageHasProjectFilter() {
    return true;
  }

  get defaultSortKey() {
    return 'created_at';
  }

  get batchActions() {
    const { selectedRowKeys = [], data = [] } = this.store.list;
    const selectedRows = selectedRowKeys.map((key) => {
      return data.find((it) => it.id === key);
    });
    const allIronic = selectedRows.every((it) => isIronicInstance(it));
    const noIronic = selectedRows.every((it) => !isIronicInstance(it));

    const { hasAdminRole } = this;

    if (allIronic) {
      return hasAdminRole
        ? actionConfigs.adminBatchActionsForIronic
        : actionConfigs.batchActionsForIronic;
    }
    if (noIronic) {
      return hasAdminRole
        ? actionConfigs.adminBatchActions
        : actionConfigs.batchActions;
    }
    return hasAdminRole
      ? actionConfigs.adminBatchActionsForOthers
      : actionConfigs.batchActionsForOthers;
  }

  getCheckboxProps(record) {
    return {
      name: record.name,
    };
  }

  watchVerifyResize() {
    this.dispose = reaction(
      () => {
        const { data } = this.store.list;
        return data && data.length > 0
          ? data.filter((instance) => instance.status === 'verify_resize')
          : [];
      },
      (verifyResizeInstances) => {
        if (verifyResizeInstances.length === 0) return;
        verifyResizeInstances.forEach((instance) => {
          if (!this.notifiedInstances.has(instance.id)) {
            Notify.warn(
              t(
                `Waiting for user to Confirm/Revert the Resize for\n ${instance.id}`
              )
            );
            this.notifiedInstances.add(instance.id);
          }
        });
      },
      {
        fireImmediately: false,
        delay: 100,
      }
    );
  }

  componentWillUnmount() {
    super.componentWillUnmount();

    if (this.dispose) {
      this.dispose();
    }
    this.notifiedInstances.clear();
  }

  getColumns() {
    const columns = [
      {
        title: t('ID/Name'),
        dataIndex: 'name',
        routeName: this.getRouteName('instanceDetail'),
        sortKey: 'display_name',
        render: (_, row) => (
          <div className={styles['title-col']}>
            <span className={styles['instance-name']}>{row.name}</span>
            <div className={styles['instance-id-row']}>
              <Tooltip title={row.id}>
                <Link
                  className={styles['instance-id-link']}
                  to={
                    this.isAdminPage
                      ? `/compute/instance-admin/detail/${row.id}`
                      : `/compute/instance/detail/${row.id}`
                  }
                >
                  {row.id}
                </Link>
              </Tooltip>
              <CubeCopyButton>{row.id}</CubeCopyButton>
            </div>
          </div>
        ),
      },
      {
        title: t('Project ID/Name'),
        dataIndex: 'project_name',
        isHideable: true,
        isDefaultHidden: true,
        hidden: !this.isAdminPage,
        sortKey: 'project_id',
      },
      {
        title: t('Usage'),
        dataIndex: 'usage',
        isHideable: true,
        sorter: false,
        // label + tag slot + bar + percentage
        width: 260,
        render: (_, row) => this.renderUsage(row),
      },
      {
        title: t('Host'),
        dataIndex: 'host',
        isHideable: true,
        isDefaultHidden: true,
        hidden: !this.isAdminPage,
      },
      {
        title: t('Image'),
        dataIndex: 'image_os_distro',
        isHideable: true,
        isDefaultHidden: true,
        render: (value, record) => (
          <ImageType type={value} title={record.image_name} />
        ),
        stringify: (_, record) => record.image_name,
        sorter: false,
        width: 80,
      },
      {
        title: t('Instance IP'),
        dataIndex: 'fixed_addresses',
        sorter: false,
        isHideable: true,
        render: (fixed_addresses) => {
          if (!fixed_addresses.length) {
            return '-';
          }
          return fixed_addresses.map((it) => <div key={it}>{it}</div>);
        },
        stringify: (value) => value.join(',') || '-',
      },
      {
        title: t('Floating IP'),
        dataIndex: 'floating_addresses',
        isHideable: true,
        sorter: false,
        render: (addresses) => {
          if (!addresses.length) {
            return '-';
          }
          return addresses.map((it) => (
            <div key={it}>
              {it}
              <br />
            </div>
          ));
        },
        stringify: (addresses) => addresses.join(',') || '-',
      },
      {
        title: t('Flavor'),
        dataIndex: 'flavor',
        sorter: false,
        isHideable: true,
        isDefaultHidden: this.isAdminPage,
        render: (value, record) =>
          isIronicInstance(record)
            ? `${value}(${t('Ironic Instance')})`
            : value,
      },
      {
        title: t('Status'),
        dataIndex: 'status',
        sorter: false,
        render: (value) => instanceStatus[value && value.toLowerCase()] || '-',
      },
      {
        title: 'vCPUs',
        dataIndex: ['flavor_info', 'vcpus'],
        sorter: false,
      },
      {
        title: 'RAM',
        dataIndex: ['flavor_info', 'ram'],
        sorter: false,
      },
      {
        title: t('Tags'),
        dataIndex: 'tags',
        render: (tags) =>
          !tags?.length ? (
            '-'
          ) : (
            <div className={styles['tag-list']}>
              {tags.map((tag, index) => (
                <PlainTag key={index}>{tag}</PlainTag>
              ))}
            </div>
          ),
        isHideable: true,
        sorter: false,
        isDefaultHidden: true,
      },
      {
        title: t('Locked'),
        dataIndex: 'locked',
        isHideable: true,
        render: lockRender,
        width: 80,
        stringify: (value) => (value ? t('Locked') : t('Not locked')),
      },
      {
        title: t('Created At'),
        dataIndex: 'created_at',
        isHideable: true,
        valueRender: 'sinceTime',
      },
    ];
    if (this.inFlavorDetailPage) {
      return columns.filter((it) => it.dataIndex !== 'flavor');
    }
    if (this.inHostDetailPage) {
      return columns.filter((it) => it.dataIndex !== 'host');
    }
    return columns;
  }

  get actionConfigs() {
    const { batchActions } = this;
    if (this.isAdminPage) {
      return {
        ...actionConfigs.adminActions,
        batchActions,
      };
    }
    if (this.inFlavorDetailPage) {
      return {
        ...actionConfigs.actionConfigs,
        primaryActions: [],
        batchActions,
      };
    }
    return {
      ...actionConfigs.actionConfigs,
      batchActions,
    };
  }

  get searchFilters() {
    const ipFilter = this.isFilterByBackend
      ? {
          label: t('Instance IP'),
          name: 'ip',
        }
      : {
          label: t('Instance IP'),
          name: 'fixed_addresses',
          filterFunc: (val, filterVal) => {
            return (val || []).some((v) =>
              v.includes((filterVal || '').trim())
            );
          },
        };
    return [
      {
        label: t('Name'),
        name: 'name',
      },
      ipFilter,
      ...(this.isAdminPage
        ? [
            {
              label: t('Project Name'),
              name: 'project_name',
            },
            {
              label: t('Project ID'),
              name: 'project_id',
            },
          ]
        : []),
      ...(this.isAdminPage && !this.inHostDetailPage
        ? [
            {
              label: t('Host'),
              name: 'host',
            },
          ]
        : []),
      instanceStatusFilter,
    ];
  }

  updateFetchParamsByPage = (params) => {
    const { id, ...rest } = params;
    const newParams = { ...rest };
    if (this.inHostDetailPage) {
      const { detail: { service: { host } = {} } = {} } = this.props;
      newParams.host = host;
    }
    if (this.inFlavorDetailPage) {
      const { detail: { id: flavor } = {} } = this.props;
      newParams.flavor_id = flavor;
    }
    return newParams;
  };

  updateFetchParams = (params) => {
    const { detail = {} } = this.props;
    const { members } = detail;
    const { id, ...rest } = params;
    const newParams = { ...rest };
    if (this.inServerGroupDetailPage) {
      newParams.members = members;
      newParams.isServerGroup = true;
    }
    return newParams;
  };
}

export default inject('rootStore')(observer(Instance));
