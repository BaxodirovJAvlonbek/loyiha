'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { dateTime, type Page } from '../lib/types';
import { Empty, Failure, Loading } from './common';
import { Pager } from './finance';

type Summary = { lastSuccessfulNotification: { sentAt: string | null; type: string } | null; pendingTelegram: number; failedTelegram: number; unassignedCleaning: number; lastBreakfast: { snapshotAt: string; serviceDate: string; guestCount: number; delayed: boolean } | null;
  schedule: { breakfast: string; housekeeping: string; timezone: string }; jobs: { id: string; type: string; serviceDate: string; status: string; attempts: number }[] };
type Notification = { id: string; type: string; channel: string; status: string; attempts: number; lastError: string | null; createdAt: string; sentAt: string | null; resolvedAt: string | null; user: { username: string } };
const typeNames: Record<string, string> = { BREAKFAST_DAILY: 'Kunlik nonushta', HOUSEKEEPING_DAILY: 'Kunlik tozalash', NEW_FULL_CLEANING: 'Yangi to‘liq tozalash', TASK_ASSIGNED: 'Vazifa biriktirildi', UNASSIGNED_CLEANING_ALERT: 'Biriktirilmagan vazifa' };
const statusNames: Record<string, string> = { PENDING: 'Kutilmoqda', SENDING: 'Yuborilmoqda', SENT: 'Yuborilgan', FAILED: 'Yetkazilmadi', RUNNING: 'Bajarilmoqda', COMPLETED: 'Tugallangan' };
const errorNames: Record<string, string> = { TELEGRAM_BLOCKED: 'Bot bloklangan yoki chatga ruxsat yo‘q', TELEGRAM_RATE_LIMIT: 'Telegram kutishni talab qildi', TELEGRAM_REJECTED: 'Telegram so‘rovni rad etdi', DELIVERY_UNCERTAIN: 'Yetkazilganligi nomaʼlum', LINK_OR_ROLE_REVOKED: 'Ulanish yoki xodim ruxsati faol emas', TASK_NO_LONGER_ASSIGNED: 'Vazifa qayta biriktirilgan yoki yakunlangan', STALE_DAILY_PLAN: 'Reja sanasi o‘tgan', REPORT_NOT_FOUND: 'Hisobot topilmadi' };
export function AutomationStatus() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['automation', 'summary'], queryFn: () => api<Summary>('/notifications/status'), refetchInterval: 10000 });
  const history = useQuery({ queryKey: ['automation', 'notifications', page], queryFn: () => api<Page<Notification>>(`/notifications?page=${page}&pageSize=10`), refetchInterval: 10000 });
  return <section className="dashboard-section" aria-labelledby="automation-heading"><h2 id="automation-heading">Telegram va kunlik hisobotlar</h2>
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : <>
      <dl className="automation-summary"><div><dt>Yuborish kutilmoqda</dt><dd>{query.data.pendingTelegram}</dd></div><div><dt>Yetkazilmagan</dt><dd>{query.data.failedTelegram}</dd></div><div><dt>Xodim biriktirilmagan</dt><dd>{query.data.unassignedCleaning}</dd></div><div><dt>Oxirgi nonushta hisoboti</dt><dd>{query.data.lastBreakfast ? dateTime(query.data.lastBreakfast.snapshotAt) : 'Hali yaratilmagan'}</dd></div></dl>
      <p className="helper">Oxirgi muvaffaqiyatli Telegram xabari: {query.data.lastSuccessfulNotification?.sentAt ? dateTime(query.data.lastSuccessfulNotification.sentAt) : 'Hali yuborilmagan'}.</p>
      <p className="helper">Kunlik reja: nonushta {query.data.schedule.breakfast}, tozalash {query.data.schedule.housekeeping} · {query.data.schedule.timezone}. {query.data.lastBreakfast?.delayed ? 'Oxirgi nonushta hisoboti kechiktirib yaratilgan.' : 'Hisobotlar ro‘yxat maʼlumotlari asosida hisoblanadi.'} Biriktirilmagan vazifalarni Tozalash bo‘limida taqsimlang.</p>
      <details className="automation-history"><summary>Yetkazish va ishlar tarixi</summary><div className="workspace">
        {history.isPending ? <Loading /> : history.error ? <Failure error={history.error} retry={() => void history.refetch()} /> : !history.data.items.length ? <Empty>Bildirishnomalar hali yaratilmagan.</Empty> : <div className="table-scroll"><table><thead><tr><th>Bildirishnoma</th><th>Xodim</th><th>Kanal</th><th>Holat</th><th>Urinish</th><th>Yaratilgan</th><th>Natija</th></tr></thead><tbody>{history.data.items.map(item => <tr key={item.id}><td>{typeNames[item.type] ?? 'Xizmat bildirishnomasi'}</td><td>{item.user.username}</td><td>{item.channel === 'IN_APP' ? 'Ichki ogohlantirish' : 'Telegram'}</td><td>{item.resolvedAt ? 'Hal qilingan' : statusNames[item.status]}</td><td>{item.attempts}</td><td>{dateTime(item.createdAt)}</td><td>{item.sentAt ? dateTime(item.sentAt) : item.lastError ? errorNames[item.lastError] ?? 'Keyinroq holatni tekshiring' : '—'}</td></tr>)}</tbody></table></div>}
        {history.data && <Pager page={page} pageSize={10} total={history.data.total} onChange={setPage} />}</div>
        {query.data.jobs.length > 0 && <div className="table-scroll job-history"><table><caption>Kunlik ishlar</caption><thead><tr><th>Ish</th><th>Xizmat sanasi</th><th>Holat</th><th>Urinish</th></tr></thead><tbody>{query.data.jobs.map(job => <tr key={job.id}><td>{job.type === 'BREAKFAST' ? 'Nonushta' : 'Tozalash'}</td><td>{job.serviceDate.slice(0, 10)}</td><td>{statusNames[job.status]}</td><td>{job.attempts}</td></tr>)}</tbody></table></div>}
      </details>
    </>}
  </section>;
}
