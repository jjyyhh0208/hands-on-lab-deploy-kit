import { helpView, isRaised } from './help';
import { nowIso } from './http';
import type { ClassRecord, OutlineSnapshot, ParticipantRecord } from './store/types';

export const STATUSES = ['not_started', 'working', 'waiting_gate', 'ready', 'finished'] as const;
export type ParticipantStatus = (typeof STATUSES)[number];

export interface Cursor {
  sectionId: string;
  stepId: string;
  actionIndex: number;
}

export interface OutlineSection {
  id: string;
  title: string;
  start: number;
  total: number;
}

export interface Outline {
  flat: Cursor[];
  sections: OutlineSection[];
}

const STORED_OUTLINE_LIMIT = 28_000;

export function serializeOutline(outline: OutlineSnapshot): string {
  const json = JSON.stringify(outline.sections.map((s) => [s.id, s.title, s.steps.map((st) => [st.id, st.actions])]));
  if (json.length > STORED_OUTLINE_LIMIT) throw new Error('lab outline is too large to store');
  return json;
}

export function parseStoredOutline(json: string): OutlineSnapshot {
  const rows = JSON.parse(json) as [string, string, [string, number][]][];
  return {
    sections: rows.map(([id, title, steps]) => ({ id, title, steps: steps.map(([stepId, actions]) => ({ id: stepId, actions })) })),
  };
}

export function buildOutline(snapshot: OutlineSnapshot): Outline {
  const flat: Cursor[] = [];
  const sections = snapshot.sections.map((s) => {
    const start = flat.length;
    for (const step of s.steps) {
      for (let i = 0; i < step.actions; i++) flat.push({ sectionId: s.id, stepId: step.id, actionIndex: i });
    }
    return { id: s.id, title: s.title, start, total: flat.length - start };
  });
  return { flat, sections };
}

export const cursorOf = (done: number, outline: Outline): Cursor | null => {
  const hit = outline.flat[done];
  return hit ? { ...hit } : null;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function participantView(p: ParticipantRecord, cls: ClassRecord, outline: Outline) {
  const total = outline.flat.length;
  const done = clamp(p.done, 0, total);
  const cursor = cursorOf(done, outline);
  const sections: Record<string, { doneActions: number; totalActions: number; completed: boolean }> = {};
  const completedSections: string[] = [];
  for (const s of outline.sections) {
    const d = clamp(done - s.start, 0, s.total);
    sections[s.id] = { doneActions: d, totalActions: s.total, completed: d === s.total };
    if (d === s.total) completedSections.push(s.id);
  }

  let status: ParticipantStatus;
  if (!cursor) status = 'finished';
  else if (!cls.gates[cursor.sectionId]) status = 'waiting_gate';
  else if (done === 0) status = 'not_started';
  else if (sections[cursor.sectionId]?.doneActions === 0) status = 'ready';
  else status = 'working';

  return {
    id: p.id,
    nickname: p.nickname,
    status,
    joinedAt: p.joinedAt,
    cursor,
    progress: { doneActions: done, totalActions: total, percent: total ? Math.round((done / total) * 100) : 0, sections },
    metrics: {
      misses: p.misses,
      hints: p.hints,
      lastSeenAt: p.lastSeenAt,
      currentSectionId: cursor?.sectionId ?? null,
      currentStepId: cursor?.stepId ?? null,
      completedSections,
    },
    help: helpView(p),
  };
}

export type ParticipantView = ReturnType<typeof participantView>;

export const classPublic = (cls: ClassRecord, outline: Outline) => ({
  id: cls.id,
  title: cls.title,
  labId: cls.labId,
  labTitle: cls.labTitle,
  labVersion: cls.labVersion,
  enrollmentOpen: cls.enrollmentOpen,
  archived: cls.archived,
  gates: { ...cls.gates },
  sections: outline.sections.map((s) => ({ id: s.id, title: s.title })),
});

export function classAdmin(cls: ClassRecord, outline: Outline, members: ParticipantRecord[]) {
  const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<ParticipantStatus, number>;
  for (const p of members) statusCounts[participantView(p, cls, outline).status]++;
  return {
    ...classPublic(cls, outline),
    createdAt: cls.createdAt,
    updatedAt: cls.updatedAt,
    participantCount: members.length,
    helpCount: members.filter(isRaised).length,
    statusCounts,
  };
}

export const snapshotOf = (cls: ClassRecord, outline: Outline, p: ParticipantRecord, nowMs: number) => ({
  serverTime: nowIso(nowMs),
  class: classPublic(cls, outline),
  participant: participantView(p, cls, outline),
});

export type Snapshot = ReturnType<typeof snapshotOf>;
