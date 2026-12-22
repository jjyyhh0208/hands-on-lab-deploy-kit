const toMs = (value) => (typeof value === 'number' ? value : Date.parse(value));

/** '방금 전', '12초 전', '3분 전', '2시간 전', '어제', '3일 전' */
export function relativeTime(value, now = Date.now()) {
  const t = toMs(value);
  if (!Number.isFinite(t)) return '-';
  const sec = Math.round((now - t) / 1000);
  if (sec < 0) return '방금 전';
  if (sec < 5) return '방금 전';
  if (sec < 60) return `${sec}초 전`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour}시간 전`;
  const day = Math.floor(hour / 24);
  if (day === 1) return '어제';
  if (day < 30) return `${day}일 전`;
  return formatDate(t);
}

/** 83000 -> '1분 23초', 3_700_000 -> '1시간 1분' */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const total = Math.round(ms / 1000);
  if (total < 60) return `${total}초`;
  const min = Math.floor(total / 60);
  if (min < 60) {
    const s = total % 60;
    return s ? `${min}분 ${s}초` : `${min}분`;
  }
  const hour = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${hour}시간 ${m}분` : `${hour}시간`;
}

/** 83000 -> '01:23' */
export function formatClock(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function formatDate(value) {
  const d = new Date(toMs(value));
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function formatTime(value) {
  const d = new Date(toMs(value));
  if (Number.isNaN(d.getTime())) return '-';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const formatPercent = (done, total) => (total > 0 ? Math.round((done / total) * 100) : 0);
export const formatMinutes = (min) => (min >= 60 ? formatDuration(min * 60000) : `약 ${min}분`);
