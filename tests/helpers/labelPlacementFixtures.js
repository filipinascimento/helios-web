import { labelHandleKey } from '../../src/labels/labelTypes.js';

// Late missing geometry used to be checked only after every combination of
// the preceding candidates' slots had been explored.
export function lateStalePlacementFixture(count = 8) {
  const residents = Array.from({ length: count }, (_, id) => {
    const handle = { id, identityEpoch: 1 };
    return { handle, id, key: labelHandleKey(handle), state: 'visible', opacity: 1,
      offset: { x: 0, y: 0 }, rectangle: { x: 10000 + id * 100, y: 0, width: 10, height: 10 } };
  });
  const entries = residents.map((_, index) => {
    const handle = { id: 100 + index, identityEpoch: 1 };
    return { handle, id: handle.id, key: labelHandleKey(handle), anchorX: index * 100,
      anchorY: 100, widthPx: 10, heightPx: 10, slot: 'above' };
  });
  const observations = entries.map((entry, index) => ({ ...entry,
    currentProjection: index < count - 1, placementProjectionUsable: false }));
  const actions = entries.map((challenger, index) => ({ actionId: `replace-${index}`,
    type: 'replace', challenger, incumbentKey: residents[index].key,
    incumbentHandle: residents[index].handle, eligibleIncumbents: [{ key: residents[index].key }] }));
  return { now: 2000, target: { entries }, observations,
    proposal: { now: 2000, actions, projectedDisplayedState: residents, targetEntries: entries,
      replacementTokenAllowance: count } };
}
