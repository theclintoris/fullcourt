import { useEffect, useState } from 'react';
import { playerRecordShard } from '../lib/player-records.js';

const records = import.meta.glob('../data/player-records/*.json', { import: 'default' });
const seasons = import.meta.glob('../data/player-seasons/*.json', { import: 'default' });

async function loadPlayerArchive(playerId, dataset) {
  const shard = playerRecordShard(playerId);
  const loader = dataset === 'seasons'
    ? seasons[`../data/player-seasons/${shard}.json`]
    : records[`../data/player-records/${shard}.json`];
  const entries = await loader();
  if (!entries[playerId]) throw new Error('Player archive entry is missing.');
  return entries[playerId];
}

export function usePlayerArchive(playerId, dataset = 'records') {
  const key = playerId ? `${dataset}:${playerId}` : null;
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!playerId) return undefined;
    let active = true;
    loadPlayerArchive(playerId, dataset).then((data) => {
      if (active) setResult({ key, data });
    }).catch(() => {
      if (active) setResult({ key, error: true });
    });
    return () => { active = false; };
  }, [dataset, key, playerId]);

  return key && result?.key === key ? result : { loading: Boolean(key) };
}

export function useComparisonArchives(playerIds, dataset) {
  const identities = playerIds.join(',');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!identities) return undefined;
    let active = true;
    Promise.all(identities.split(',').map((id) => loadPlayerArchive(id, dataset))).then((data) => {
      if (active) setResult({ identities, dataset, data });
    }).catch(() => {
      if (active) setResult({ identities, dataset, error: true });
    });
    return () => { active = false; };
  }, [dataset, identities]);

  return result?.identities === identities && result.dataset === dataset ? result : { loading: Boolean(identities) };
}
