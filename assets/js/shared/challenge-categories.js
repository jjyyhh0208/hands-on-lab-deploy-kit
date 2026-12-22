/*
 * Challenge categories ("구간"): the ONE place that knows their ids, labels and order.
 * Used by the validator (tools/build/lib.mjs), the capture helper, the hub (challenges/), the instructor page (admin/) and the mock API.
 * Pure (no DOM, no network), so Node and the browser import the same file. The real API (api/) only checks the shape of the id — it
 * must keep serving a manifest whose category it does not know yet (the screens file such a challenge under "기타").
 *
 * Adding a category: add it to the list below (the list order is the screen order), then give its challenges `"category": "<id>"` in lab.json.
 */

export const CHALLENGE_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'copilot-cowork', label: '코파일럿 · 코워크', icon: 'chat' }),
  Object.freeze({ id: 'code-runtime', label: '코드 · Managed Runtime', icon: 'code' }),
  Object.freeze({ id: 'studio-agent365', label: 'Copilot Studio · Agent 365', icon: 'sparkle' }),
  Object.freeze({ id: 'quiz', label: '퀴즈', icon: 'bulb' }),
]);

/** Where a challenge without a (known) category is shown: after every real category. Not a value a lab.json may use. */
export const OTHER_CATEGORY = Object.freeze({ id: 'other', label: '기타', icon: 'layers' });

export const CATEGORY_IDS = Object.freeze(CHALLENGE_CATEGORIES.map((c) => c.id));

export const isCategoryId = (value) => typeof value === 'string' && CATEGORY_IDS.includes(value);

/** Id of the category a challenge is shown under: its own when known, else 'other'. */
export const categoryIdOf = (category) => (isCategoryId(category) ? category : OTHER_CATEGORY.id);

/** Screen label of a category id ('other' and anything unknown → "기타"). */
export const categoryLabel = (id) => CHALLENGE_CATEGORIES.find((c) => c.id === id)?.label ?? OTHER_CATEGORY.label;

/** Error text for a challenge lab without a usable category (validate); null when it is fine. */
export function categoryProblem(category) {
  if (isCategoryId(category)) return null;
  const allowed = CATEGORY_IDS.map((id) => `"${id}"`).join(' · ');
  return category === undefined ? `challenge 는 category 가 필요해요 (${allowed} 중 하나).` : `category "${String(category)}" 는 알 수 없는 값이에요 (${allowed} 중 하나).`;
}

/**
 * Splits already-sorted items into the fixed category order: `[{ id, label, icon, items }]`.
 * Items keep their relative order inside a group (the caller sorts by `order` first). A category without items is left out;
 * items without a known category end up in the last group "기타". `categoryOf(item)` returns the raw category id of an item.
 */
export function groupByCategory(items, categoryOf = (item) => item?.category) {
  const buckets = new Map([...CHALLENGE_CATEGORIES, OTHER_CATEGORY].map((c) => [c.id, { id: c.id, label: c.label, icon: c.icon, items: [] }]));
  for (const item of items ?? []) buckets.get(categoryIdOf(categoryOf(item))).items.push(item);
  return [...buckets.values()].filter((group) => group.items.length > 0);
}

/** Folded sections of a screen, kept in this browser (a list of category ids under `key`). Storage that is missing or full just means "nothing folded". */
export function loadCollapsed(key, storage = globalThis.localStorage) {
  try {
    const ids = JSON.parse(storage?.getItem(key) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(key, ids, storage = globalThis.localStorage) {
  try {
    storage?.setItem(key, JSON.stringify([...ids]));
  } catch {}
}
