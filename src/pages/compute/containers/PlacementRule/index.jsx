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
import { observer, inject } from 'mobx-react';
import { Alert } from 'antd';
import Base from 'containers/List';
import globalPlacementRuleStore from 'stores/watcher/placement-rule';
import {
  ruleType,
  ruleStatus,
  stoppedAuditStates,
} from 'resources/watcher/placement-rule';
import { getOptions } from 'utils';
import { watcherEndpoint } from 'client/client/constants';
import actionConfigs from './actions';

export class PlacementRule extends Base {
  init() {
    this.store = globalPlacementRuleStore;
  }

  get policy() {
    return 'audit:get_all';
  }

  get name() {
    return t('placement rules');
  }

  get endpoint() {
    return watcherEndpoint();
  }

  get checkEndpoint() {
    return true;
  }

  renderHeader() {
    const { auditState, unsavedRules } = this.store;
    if (unsavedRules && !auditState) {
      return (
        <Alert
          type="error"
          showIcon
          message={t(
            'The rules below are not saved: watcher did not create their audit. Saving any rule tries again.'
          )}
        />
      );
    }
    if (!stoppedAuditStates.includes(auditState)) {
      return null;
    }
    return (
      <Alert
        type="warning"
        showIcon
        message={t(
          'The rules are not being applied: their watcher audit is {state}. Saving any rule starts it again.',
          { state: auditState }
        )}
      />
    );
  }

  getColumns = () => [
    {
      title: t('Name'),
      dataIndex: 'name',
    },
    {
      title: t('Rule'),
      dataIndex: 'type',
      valueMap: ruleType,
    },
    {
      title: t('Hosts'),
      dataIndex: 'hosts',
      isHideable: true,
      render: (value) => (value && value.length ? value.join(', ') : '-'),
    },
    {
      title: t('Instances'),
      dataIndex: 'members',
      stringify: (members) =>
        members.map((it) => `${it.name} · ${it.host || '-'}`).join('\n'),
      render: (members) =>
        members.map((it) => (
          <div key={it.id}>
            {it.name} · {it.host || '-'}
          </div>
        )),
    },
    {
      title: t('Status'),
      dataIndex: 'status',
      valueMap: ruleStatus,
    },
  ];

  get actionConfigs() {
    return actionConfigs;
  }

  get searchFilters() {
    return [
      {
        label: t('Name'),
        name: 'name',
      },
      {
        label: t('Rule'),
        name: 'type',
        options: getOptions(ruleType),
      },
      {
        label: t('Status'),
        name: 'status',
        options: getOptions(ruleStatus),
      },
    ];
  }
}

export default inject('rootStore')(observer(PlacementRule));
