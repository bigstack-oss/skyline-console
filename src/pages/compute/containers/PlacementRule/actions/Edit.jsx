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
import { Create } from './Create';

export class Edit extends Create {
  static id = 'edit';

  static title = t('Edit');

  static policy = 'audit:update';

  get name() {
    return t('Edit placement rule');
  }

  get isEdit() {
    return true;
  }

  get defaultValue() {
    const { name, type, hosts = [], members = [] } = this.item;
    return {
      name,
      type,
      hosts,
      instances: {
        selectedRowKeys: members.map((it) => it.id),
        selectedRows: members,
      },
    };
  }

  onSubmit = (values) => {
    const { name, enabled } = this.item;
    const rule = this.getRule(values);
    // not on the form: keep it as it is
    if (enabled !== undefined) {
      rule.enabled = enabled;
    }
    return this.store.updateRule(name, rule);
  };
}

export default inject('rootStore')(observer(Edit));
