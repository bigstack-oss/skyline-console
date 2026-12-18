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
import { has } from 'lodash';
import client from 'client';
import { ModalAction } from 'containers/Action';
import { ServerStore } from 'stores/nova/instance';
import globalPlacementRuleStore from 'stores/watcher/placement-rule';
import { instanceSelectTablePropsBackend } from 'resources/nova/instance';
import { ruleType, hostRuleTypes } from 'resources/watcher/placement-rule';

export class Create extends ModalAction {
  static id = 'create';

  static title = t('Create Placement Rule');

  static policy = 'audit:create';

  static allowed = () => Promise.resolve(true);

  static get modalSize() {
    return 'large';
  }

  getModalSize() {
    return 'large';
  }

  get name() {
    return t('Create placement rule');
  }

  init() {
    this.store = globalPlacementRuleStore;
    this.vmStore = new ServerStore();
    this.state.hosts = [];
    this.state.type = this.defaultValue.type;
    this.getHosts();
  }

  async getHosts() {
    const { services = [] } = await client.nova.services.list({
      binary: 'nova-compute',
    });
    const hosts = [...new Set(services.map((it) => it.host))].sort();
    this.setState({ hosts });
  }

  get defaultValue() {
    return { type: 'affinity' };
  }

  get isEdit() {
    return false;
  }

  onValuesChange = (changedFields) => {
    if (has(changedFields, 'type')) {
      this.setState({ type: changedFields.type });
    }
  };

  checkName = (rule, value) => {
    const taken = (this.store.list.data || []).some((it) => it.name === value);
    if (!this.isEdit && taken) {
      return Promise.reject(t('A rule with this name already exists'));
    }
    return Promise.resolve();
  };

  get formItems() {
    const { hosts, type } = this.state;
    const types = Object.keys(ruleType).map((it) => ({
      value: it,
      label: ruleType[it],
    }));
    return [
      {
        name: 'name',
        label: t('Name'),
        // A name is not changed by an edit, and one written outside the
        // console may not pass the name check.
        type: this.isEdit ? 'label' : 'input-name',
        required: !this.isEdit,
        validator: this.isEdit ? undefined : this.checkName,
      },
      {
        name: 'type',
        label: t('Rule'),
        type: 'select',
        options: types,
        required: true,
      },
      {
        name: 'hosts',
        label: t('Hosts'),
        type: 'select',
        mode: 'multiple',
        options: hosts.map((it) => ({ value: it, label: it })),
        required: true,
        hidden: !hostRuleTypes.includes(type),
      },
      {
        name: 'instances',
        label: t('Instances'),
        type: 'select-table',
        required: true,
        isMulti: true,
        backendPageStore: this.vmStore,
        extraParams: { all_projects: true },
        ...instanceSelectTablePropsBackend,
      },
    ];
  }

  getRule(values) {
    const { name, type, hosts = [], instances = {} } = values;
    const rule = {
      name: this.isEdit ? this.item.name : name,
      type,
      instances: instances.selectedRowKeys || [],
    };
    if (hostRuleTypes.includes(type)) {
      rule.hosts = hosts;
    }
    return rule;
  }

  onSubmit = (values) => this.store.createRule(this.getRule(values));
}

export default inject('rootStore')(observer(Create));
