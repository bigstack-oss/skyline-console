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

import { action, observable } from 'mobx';
import { get } from 'lodash';
import client from 'client';
import Base from 'stores/base';
import {
  PLACEMENT_AUDIT_NAME,
  PLACEMENT_GOAL,
  PLACEMENT_INTERVAL,
  PLACEMENT_STRATEGY,
  stoppedAuditStates,
  getRuleStatus,
} from 'resources/watcher/placement-rule';

// The VMs of a rule; a rule written by hand may not hold a list.
const ruleInstances = (rule) =>
  Array.isArray(rule.instances) ? [...new Set(rule.instances)] : [];

export class PlacementRuleStore extends Base {
  // state of the audit the rules live in, null when there is none
  @observable
  auditState = null;

  // rules whose audit could not be created again after the stopped one was
  // deleted: they are only here until a save creates the audit
  @observable
  unsavedRules = null;

  get client() {
    return client.watcher.audits;
  }

  async fetchAudit() {
    const { audits = [] } = await this.client.listDetail();
    return audits.find((it) => it.name === PLACEMENT_AUDIT_NAME) || null;
  }

  async requestListAll() {
    const audit = await this.fetchAudit();
    this.auditState = audit ? audit.state : null;
    const rules = this.storedRules(audit);
    return rules.map((rule) => ({ ...rule, id: rule.name }));
  }

  storedRules(audit) {
    if (!audit && this.unsavedRules) {
      return this.unsavedRules;
    }
    const { rules = [] } = (audit && audit.parameters) || {};
    return Array.isArray(rules) ? rules : [];
  }

  async fetchServers(ids) {
    const servers = await Promise.all(
      ids.map((id) =>
        client.nova.servers
          .show(id)
          .then(({ server }) => server)
          // a deleted VM drops out of the rule; on any other error keep it,
          // or saving an edit would take it out
          .catch((e) =>
            get(e, 'response.status') === 404 ? null : { id, name: id }
          )
      )
    );
    const byId = {};
    servers.filter(Boolean).forEach((it) => {
      byId[it.id] = it;
    });
    return byId;
  }

  async listDidFetch(items) {
    const ids = [...new Set(items.flatMap(ruleInstances))];
    const byId = await this.fetchServers(ids);
    return items.map((rule) => {
      const members = ruleInstances(rule)
        .filter((id) => byId[id])
        .map((id) => ({
          id,
          name: byId[id].name,
          host: byId[id]['OS-EXT-SRV-ATTR:host'],
        }));
      const hosts = members.map((it) => it.host);
      return {
        ...rule,
        members,
        status: getRuleStatus(rule, hosts),
      };
    });
  }

  // Read the rules as stored now, change them, and write them back. The
  // first rule creates the audit; one that does not run is replaced, since
  // its name stays taken until it is deleted.
  async saveRules(change) {
    const audit = await this.fetchAudit();
    const parameters = (audit && audit.parameters) || {};
    const rules = change(this.storedRules(audit));
    if (audit && !stoppedAuditStates.includes(audit.state)) {
      return this.client.patch(audit.uuid, [
        { op: 'replace', path: '/parameters', value: { ...parameters, rules } },
      ]);
    }
    if (audit) {
      await this.client.delete(audit.uuid);
    }
    return this.createAudit(rules);
  }

  // The rules live only in the audit. Once a stopped one is deleted, a
  // failed create would lose them: it is tried twice, and then the rules
  // are kept here for the page to show and for the next save.
  async createAudit(rules) {
    const body = {
      name: PLACEMENT_AUDIT_NAME,
      audit_type: 'CONTINUOUS',
      interval: PLACEMENT_INTERVAL,
      auto_trigger: true,
      goal: PLACEMENT_GOAL,
      strategy: PLACEMENT_STRATEGY,
      parameters: { rules },
    };
    let result;
    try {
      result = await this.client.create(body);
    } catch (e) {
      try {
        result = await this.client.create(body);
      } catch (err) {
        this.unsavedRules = rules;
        throw err;
      }
    }
    this.unsavedRules = null;
    return result;
  }

  @action
  createRule(rule) {
    return this.submitting(
      this.saveRules((rules) => {
        if (rules.some((it) => it.name === rule.name)) {
          throw new Error(t('A rule with this name already exists'));
        }
        return [...rules, rule];
      })
    );
  }

  @action
  updateRule(name, rule) {
    return this.submitting(
      this.saveRules((rules) => {
        if (!rules.some((it) => it.name === name)) {
          throw new Error(t('The rule {name} no longer exists', { name }));
        }
        return rules.map((it) => (it.name === name ? rule : it));
      })
    );
  }

  @action
  deleteRule(name) {
    return this.submitting(
      this.saveRules((rules) => rules.filter((it) => it.name !== name))
    );
  }
}

const globalPlacementRuleStore = new PlacementRuleStore();
export default globalPlacementRuleStore;
