'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { dateTime, type Page } from '../lib/types';
import { employeeName, reportStatusNames, type CheckoutReport, type WaitingStay } from '../lib/housekeeping-types';
import { Drawer } from './ui/dialog';
import { Button } from './ui/button';
import { Empty, Failure, Field, Loading } from './common';
import { Pager, refreshHotel, StayAccountContent } from './finance';

export function ReportCreate({ open, onClose, initialStayId = '' }: { open: boolean; onClose: () => void; initialStayId?: string }) {
  return <Drawer open={open} onOpenChange={value => { if (!value) onClose(); }} title="Mehmon ketganini bildirish" description="Bildirishnoma xonani bo‘shatmaydi. Qabulxona haqiqiy ketishni tekshiradi.">{open && <ReportForm key={initialStayId} onDone={onClose} initialStayId={initialStayId} />}</Drawer>;
}
function ReportForm({ onDone, initialStayId }: { onDone: () => void; initialStayId: string }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState(initialStayId);
  const [notes, setNotes] = useState('');
  const query = useQuery({ queryKey: ['checkout-reports', 'eligible'], queryFn: () => api<WaitingStay[]>('/checkout-reports/eligible-rooms') });
  const save = useMutation({ mutationFn: () => { const stay = query.data?.find(item => item.id === selected); if (!stay) throw new Error('Band xonani tanlang'); return api('/checkout-reports', 'POST', { stayId: stay.id, roomId: stay.roomId, notes }); },
    onSuccess: async () => { await refreshHotel(client); toast.success('Bildirishnoma qabul qilindi. Xona tasdiqqacha band qoladi'); onDone(); }, onError: (error: Error) => toast.error(error.message) });
  return <form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.length ? <Empty>Bildirish uchun band xona mavjud emas.</Empty> : <Field label="Band xona"><select required value={selected} onChange={event => setSelected(event.target.value)}><option value="">Xonani tanlang</option>{query.data.map(stay => <option key={stay.id} value={stay.id}>{stay.room.number}-xona · {stay._count.guests} kishi</option>)}</select></Field>}
    <Field label="Kuzatuv izohi (ixtiyoriy)"><textarea rows={4} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></Field><p className="helper">Pasport, telefon yoki to‘lov maʼlumotlarini yozmang. Taxminiy ketishni bildirish haqiqiy ketishni tasdiqlamaydi.</p>
    {save.error && <p role="alert" className="field-error">{save.error.message}</p>}<Button type="submit" disabled={save.isPending || !selected}>Bildirishnomani yuborish</Button>
  </form>;
}

function ReportReview({ id, onClose }: { id: string | null; onClose: () => void }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<'review' | 'confirm' | 'reject'>('review');
  const [acknowledged, setAcknowledged] = useState(false);
  const query = useQuery({ queryKey: ['checkout-reports', 'detail', id], queryFn: () => api<CheckoutReport>(`/checkout-reports/${id}`), enabled: Boolean(id), refetchInterval: 10000 });
  const reject = useMutation({ mutationFn: () => api(`/checkout-reports/${id}/reject`, 'POST', { confirm: true }),
    onSuccess: async () => { await refreshHotel(client); toast.success('Bildirishnoma rad etildi. Yashash faol qoladi'); onClose(); }, onError: async (error: Error) => { toast.error(error.message); await query.refetch(); } });
  return <Drawer open={Boolean(id)} onOpenChange={open => { if (!open) onClose(); }} title="Ketish bildirishnomasini tekshirish" description="Haqiqiy ketishni faqat qabulxona yoki administrator tasdiqlaydi.">
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : query.data && <div className="form-stack">
      <h3>{query.data.room.number}-xona</h3><p>{employeeName(query.data.reportedBy)} · {dateTime(query.data.reportedAt)}</p><p className="preserve-text">{query.data.notes || 'Izoh kiritilmagan.'}</p><p>Holat: {reportStatusNames[query.data.status]}</p>
      {query.data.status === 'PENDING' && (mode === 'confirm' ? <StayAccountContent stayId={query.data.stayId} reportId={query.data.id} intent="checkout" onDone={onClose} /> : mode === 'reject' ? <>
        <p>Bildirishnoma rad etiladi. Xona band, yashash faol qoladi; to‘liq tozalash yaratilmaydi.</p><label className="checkbox-row"><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} /><span>Mehmon hali joylashganini tekshirdim</span></label><Button disabled={!acknowledged || reject.isPending} onClick={() => reject.mutate()}>Hali band deb belgilash</Button>
      </> : <div className="row-actions"><Button onClick={() => setMode('confirm')}>Ketishni tasdiqlash</Button><Button variant="outline" onClick={() => setMode('reject')}>Hali band</Button></div>)}
      {mode !== 'review' && query.data.status === 'PENDING' && <Button variant="outline" onClick={() => { setMode('review'); setAcknowledged(false); }}>Ko‘rib chiqishga qaytish</Button>}
    </div>}
  </Drawer>;
}

export function ReportInbox() {
  const [page, setPage] = useState(1);
  const [id, setId] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['checkout-reports', 'inbox', page], queryFn: () => api<Page<CheckoutReport>>(`/checkout-reports?status=PENDING&page=${page}`), refetchInterval: 10000 });
  return <section className="dashboard-section" aria-labelledby="reports-heading"><div className="section-heading"><h2 id="reports-heading">Ketish bildirishnomalari <span className="report-count" aria-label="Kutilayotgan bildirishnomalar">{query.data?.total ?? '…'}</span></h2></div><div className="workspace">
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Ko‘rib chiqilmagan bildirishnomalar yo‘q.</Empty> : <div className="table-scroll"><table><thead><tr><th>Xona / mehmon</th><th>Xodim</th><th>Bildirilgan vaqt</th><th>Rejadagi ketish</th><th>Izoh / yashash</th><th>Amal</th></tr></thead><tbody>{query.data.items.map(report => <tr key={report.id}><td><strong>{report.room.number}-xona</strong><small>{report.primaryGuest?.lastName} {report.primaryGuest?.firstName}</small></td><td>{employeeName(report.reportedBy)}</td><td>{dateTime(report.reportedAt)}</td><td>{dateTime(report.stay.plannedCheckOut)}</td><td><span className="preserve-text">{report.notes || '—'}</span><small>{report.stay.status === 'ACTIVE' ? 'Yashash faol' : 'Yashash holati o‘zgargan'}</small></td><td><Button variant="outline" onClick={() => setId(report.id)}>Ko‘rib chiqish</Button></td></tr>)}</tbody></table></div>}
    {query.data && <Pager page={page} total={query.data.total} onChange={setPage} />}</div><ReportReview key={id ?? 'closed'} id={id} onClose={() => setId(null)} />
  </section>;
}

export function MyReports() {
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['checkout-reports', 'mine', page], queryFn: () => api<Page<CheckoutReport>>(`/checkout-reports?page=${page}&direction=desc`), refetchInterval: 10000 });
  return <section className="dashboard-section"><h2>Mening bildirishnomalarim</h2><div className="workspace">{query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Hali bildirishnoma yuborilmagan.</Empty> : <div className="table-scroll"><table><thead><tr><th>Xona</th><th>Holat</th><th>Bildirilgan</th><th>Ko‘rib chiqilgan</th></tr></thead><tbody>{query.data.items.map(report => <tr key={report.id}><td>{report.room.number}</td><td>{reportStatusNames[report.status]}</td><td>{dateTime(report.reportedAt)}</td><td>{report.reviewedAt ? dateTime(report.reviewedAt) : 'Kutilmoqda'}</td></tr>)}</tbody></table></div>}{query.data && <Pager page={page} total={query.data.total} onChange={setPage} />}</div></section>;
}
