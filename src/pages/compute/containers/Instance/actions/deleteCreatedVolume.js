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

import globalVolumeStore from 'stores/cinder/volume';
import Notify from 'components/Notify';

const errorDetail = (err) => {
  const { data } = (err && err.response) || {};
  const first = data && Object.values(data)[0];
  return (first && first.message) || (err && err.message) || '';
};

// Deletes a volume this page made for an instance. A volume cinder does not
// delete stays in the project and uses quota, so the user is told its name.
// Resolves to whether the volume was deleted; it never rejects.
export const deleteCreatedVolume = async ({ id, name }) => {
  try {
    await globalVolumeStore.deleteWhenReady(id);
    return true;
  } catch (err) {
    Notify.warn(
      t('Volume {name} was not deleted. Delete it on the Volumes page.', {
        name: name || id,
      }),
      errorDetail(err)
    );
    return false;
  }
};
