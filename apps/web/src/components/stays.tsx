'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { dateTime, money, type Page, type Stay } from '../lib/types';
import { Drawer } from './ui/dialog';
import { Button } from './ui/button';
import { Empty, Failure, Field, Loading } from './common';
import { PaymentBadge, refreshHotel, StayFinanceDialog, type FinanceSelection } from './finance';
import { StayDocuments } from './documents';
export function Stays() {
  const client = useQueryClient();
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Stay>();
  const [departureDate, setDate] = useState('');
  const [notes, setNotes] = useState('');
  const [selection, setSelection] = useState<FinanceSelection | null>(null);
  const query = useQuery({ queryKey: ['stays', status, page], queryFn: () => api<Page<Stay>>(`/stays?status=${status}&page=${page}`), refetchInterval: 10000 });
  const save = useMutation({ mutationFn: () => api(`/stays/${selected?.id}`, 'PATCH', { departureDate, notes }),
    onSuccess: async () => { await refreshHotel(client); setSelected(undefined); toast.success('Yashash maʼlumotlari saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  return <><div className="page-heading"><div><h1>Yashashlar</h1><p>Faol yashashlar va saqlangan tarix</p></div><label className="field"><span>Holat</span><select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="ACTIVE">Faol</option><option value="CHECKED_OUT">Yakunlangan</option><option value="CANCELLED">Bekor qilingan</option></select></label></div>
    <p className="notice">Rejalashtirilgan ketish mehmonning ketganini tasdiqlamaydi. Faqat qabulxona yoki administrator haqiqiy ketishni tasdiqlaydi.</p>
    {status !== 'ACTIVE' && <p className="helper">Yakunlangan yoki bekor qilingan yashash sanalari tarix uchun saqlanadi va tahrirlanmaydi. Mehmon profilini Mijozlar bo‘limida yangilash mumkin; to‘lov va hujjatlar o‘z tarixini saqlaydi.</p>}
    <section className="workspace">{query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Bu holatda yashashlar mavjud emas.</Empty> : <div className="table-scroll"><table><thead><tr><th>Xona</th><th>Mehmonlar</th><th>Kelish</th><th>Rejadagi ketish</th><th>Jami / to‘lov holati</th><th>Amallar</th></tr></thead><tbody>{query.data.items.map(stay => <tr key={stay.id}><td><strong>{stay.room.number}</strong></td><td>{stay.guests.map(({ guest }) => `${guest.lastName} ${guest.firstName}`).join(', ')}</td><td>{dateTime(stay.actualCheckIn)}</td><td>{dateTime(stay.plannedCheckOut)}</td><td>{money(stay.totalAmount)}<br /><PaymentBadge status={stay.paymentStatus} /><small>Qoldiq: {money(stay.remainingBalance)}</small></td><td><div className="row-actions"><StayDocuments stayId={stay.id} status={stay.status} /><Button variant="outline" onClick={() => setSelection({ stayId: stay.id, intent: 'payment' })}>Hisob va to‘lovlar</Button>{stay.status === 'ACTIVE' ? <Button variant="outline" onClick={() => { setSelected(stay); setDate(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(stay.plannedCheckOut))); setNotes(stay.notes ?? ''); }}>Tahrirlash</Button> : null}{stay.status === 'ACTIVE' && <Button onClick={() => setSelection({ stayId: stay.id, intent: 'checkout' })}>Ketishni tasdiqlash</Button>}</div></td></tr>)}</tbody></table></div>}
      <div className="pagination"><span>{query.data?.total ?? 0} ta yashash</span><div><Button variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Oldingi</Button><span>{page}</span><Button variant="outline" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage(value => value + 1)}>Keyingi</Button></div></div></section>
    <Drawer open={Boolean(selected)} onOpenChange={open => { if (!open) setSelected(undefined); }} title="Yashashni tahrirlash"><form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}><Field label="Ketish sanasi"><input type="date" required value={departureDate} onChange={event => setDate(event.target.value)} /></Field><Field label="Izoh"><textarea rows={4} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></Field><Button type="submit" disabled={save.isPending}>Yashashni saqlash</Button></form></Drawer>
    <StayFinanceDialog selection={selection} onClose={() => setSelection(null)} />
  </>;
}
