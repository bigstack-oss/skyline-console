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

import Base from '../client/base';
import { watcherBase } from '../client/constants';

export class WatcherClient extends Base {
  get baseUrl() {
    return watcherBase();
  }

  get resources() {
    return [
      {
        name: 'audits',
        key: 'audits',
        responseKey: 'audit',
      },
      {
        name: 'action_plans',
        key: 'actionPlans',
        responseKey: 'action_plan',
      },
      {
        name: 'strategies',
        key: 'strategies',
        responseKey: 'strategy',
      },
    ];
  }
}

const watcherClient = new WatcherClient();
export default watcherClient;
