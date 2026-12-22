import { listChallengeInfos } from '../challenges';
import type { Ctx } from '../context';
import { badRequest, reply, type ApiRequest, type Reply } from '../http';
import { buildReport, challengeSpecs, kstDate, periodOf, type ReportEvent } from '../report';

const DAY_MS = 86_400_000;
const MAX_DAYS = 400;
/** The log (`useractivity`) did not exist before this day: an open start of the period reads from here. */
const LOG_FIRST_DAY = '2020-01-01';

/** 'YYYY-MM-DD' that is a real calendar date. */
function parseDate(raw: string | undefined, name: string): string | null {
  if (raw === undefined || raw === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const ms = match ? Date.parse(`${raw}T00:00:00+09:00`) : Number.NaN;
  if (!match || Number.isNaN(ms) || kstDate(ms) !== raw) throw badRequest(`${name} 는 YYYY-MM-DD 형식의 날짜여야 해요.`);
  return raw;
}

/**
 * The activity log lines (api/src/activity.ts, `Store.listActivity`) of the days of the period. The report only counts them: a failure to read them is
 * logged without any detail and the report is built without events (the event cards then say there is no data). `userId` is used to count distinct people
 * and never leaves buildReport. The exact window is applied again in buildReport.
 */
async function readEvents(ctx: Ctx, from: string | null, to: string | null): Promise<ReportEvent[]> {
  const fromDay = from ?? LOG_FIRST_DAY;
  const toDay = to ?? kstDate(ctx.now() + DAY_MS);
  if (fromDay > toDay) return [];
  try {
    const rows = await ctx.store.listActivity(fromDay, toDay);
    return rows.map((row) => ({
      userId: row.userId,
      type: row.type,
      at: row.at,
      challengeId: row.challengeId,
      qid: row.qid,
      correct: row.correct,
      value: row.value,
      seconds: row.seconds,
      result: row.result,
    }));
  } catch {
    ctx.log('admin: report — 활동 기록을 읽지 못했어요 (기록 없이 집계해요)');
    return [];
  }
}

/**
 * GET /api/admin/report?from=YYYY-MM-DD&to=YYYY-MM-DD — the anonymous usage report (api/src/report.ts). Whole tables are scanned: this is for a few
 * hundred users. The response holds counts only; nothing personal (no e-mail, nickname, user id) is read into it, logged or sent.
 */
export async function report(ctx: Ctx, req: ApiRequest): Promise<Reply> {
  const from = parseDate(req.query.from, 'from');
  const to = parseDate(req.query.to, 'to');
  if (from && to) {
    const days = (Date.parse(`${to}T00:00:00+09:00`) - Date.parse(`${from}T00:00:00+09:00`)) / DAY_MS;
    if (days < 0) throw badRequest('from 은 to 보다 늦을 수 없어요.');
    if (days > MAX_DAYS) throw badRequest(`기간은 ${MAX_DAYS}일 이하여야 해요.`);
  }

  const [users, progress, ledger, prizes, infos, events] = await Promise.all([
    ctx.store.listUsers(),
    ctx.store.listAllProgress(),
    ctx.store.listAllLedger(),
    ctx.store.listPrizes(),
    listChallengeInfos(ctx),
    readEvents(ctx, from, to),
  ]);
  const body = buildReport({ users, progress, ledger, prizes, challenges: challengeSpecs(infos), events, period: periodOf(from, to), nowMs: ctx.now() });
  ctx.log('admin: report');
  return reply(200, body);
}
