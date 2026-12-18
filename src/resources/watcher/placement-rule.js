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

// Placement rules live in one CONTINUOUS watcher audit, as its
// parameters.rules; the vm_placement_rules strategy moves VMs to keep them.

export const PLACEMENT_AUDIT_NAME = 'cube-vm-placement-rules';
export const PLACEMENT_STRATEGY = 'vm_placement_rules';
export const PLACEMENT_GOAL = 'unclassified';
export const PLACEMENT_INTERVAL = '60';

// an audit in these states does not run, and keeps its name until it is
// deleted; watcher lets each of them be deleted
export const stoppedAuditStates = [
  'CANCELLED',
  'FAILED',
  'SUCCEEDED',
  'SUSPENDED',
];

export const ruleType = {
  affinity: t('Together on one host'),
  'anti-affinity': t('Apart on different hosts'),
  'host-affinity': t('On the selected hosts'),
  'host-anti-affinity': t('Off the selected hosts'),
};

export const hostRuleTypes = ['host-affinity', 'host-anti-affinity'];

export const ruleStatus = {
  met: t('Met'),
  unmet: t('Not met'),
  disabled: t('Disabled'),
  unknown: t('Unknown'),
};

// Whether the rule holds where its VMs run now; the strategy's _satisfied.
export const isRuleMet = (rule, hosts) => {
  const { type, hosts: ruleHosts = [] } = rule;
  if (type === 'affinity') {
    return new Set(hosts).size <= 1;
  }
  if (type === 'anti-affinity') {
    return new Set(hosts).size === hosts.length;
  }
  if (type === 'host-affinity') {
    return hosts.every((h) => ruleHosts.includes(h));
  }
  return !hosts.some((h) => ruleHosts.includes(h));
};

// Unknown: a type the strategy skips, or a VM whose host is not known.
export const getRuleStatus = (rule, hosts) => {
  if (rule.enabled === false) {
    return 'disabled';
  }
  if (!Object.keys(ruleType).includes(rule.type) || hosts.some((it) => !it)) {
    return 'unknown';
  }
  return isRuleMet(rule, hosts) ? 'met' : 'unmet';
};
