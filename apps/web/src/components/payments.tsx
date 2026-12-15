'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { dateTime, methodNames, money, paymentNames, transactionNames, type Billing, type Page, type Payment, type Room, type Stay } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { Pager, PaymentBadge, StayAccountContent, type FinanceSelection } from './finance';

export function Payments() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [selection, setSelection] = useState<FinanceSelection | null>(null);
  const [choose, setChoose] = useState(false);
  const [staySearch, setStaySearch] = useState('');
  const [stayPage, setStayPage] = useState(1);
  const queryString = new URLSearchParams({ page: String(page), ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '')) }).toString();
  const query = useQuery({ queryKey: ['payments', queryString], queryFn: () => api<Page<Payment>>(`/payments?${queryString}`), refetchInterval: 10000 });
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<Room[]>('/rooms') });
  const stays = useQuery({ queryKey: ['stays', 'payment-select', staySearch, stayPage], queryFn: () => api<Page<Stay>>(`/stays?search=${encodeURIComponent(staySearch)}&page=${stayPage}`), enabled: choose });
  const filter = (key: string, value: string) => { setFilters(previous => ({ ...previous, [key]: value })); setPage(1); };
  return <><div className="page-heading"><div><h1>To‘lovlar</h1><p>Qayd etilgan mablag‘lar va saqlangan to‘lovlar tarixi</p></div><Button onClick={() => { setChoose(true); setStayPage(1); }}>To‘lov qo‘shish</Button></div>
    <section className="workspace"><div className="payment-filters">
      <Field label="Mehmon yoki xona bo‘yicha qidirish"><input value={filters.search ?? ''} onChange={event => filter('search', event.target.value)} maxLength={100} /></Field>
      <Field label="Xona"><select value={filters.roomId ?? ''} onChange={event => filter('roomId', event.target.value)}><option value="">Barcha xonalar</option>{rooms.data?.filter(room => room.sellable).map(room => <option key={room.id} value={room.id}>{room.number}-xona</option>)}</select></Field>
      <Field label="To‘lov usuli"><select value={filters.method ?? ''} onChange={event => filter('method', event.target.value)}><option value="">Barcha usullar</option><option value="CASH">Naqd</option><option value="CARD">Plastik</option></select></Field>
      <Field label="Yashash to‘lov holati"><select value={filters.status ?? ''} onChange={event => filter('status', event.target.value)}><option value="">Barcha holatlar</option>{Object.entries(paymentNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></Field>
      <Field label="Sana: dan"><input type="date" value={filters.from ?? ''} onChange={event => filter('from', event.target.value)} /></Field>
      <Field label="Sana: gacha"><input type="date" value={filters.to ?? ''} onChange={event => filter('to', event.target.value)} /></Field>
      <Field label="Yozuv holati"><select value={filters.transactionStatus ?? ''} onChange={event => filter('transactionStatus', event.target.value)}><option value="">Barcha yozuvlar</option>{Object.entries(transactionNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></Field>
      <Field label="Sana bo‘yicha tartib"><select value={filters.direction ?? 'desc'} onChange={event => filter('direction', event.target.value)}><option value="desc">Yangilari avval</option><option value="asc">Eskilari avval</option></select></Field>
    </div>
      <p className="helper table-note">To‘lov holati yashashning joriy jami hisobidan olinadi. Hali to‘lovsiz hisoblar boshqaruv panelining qarzdorlik bo‘limida ko‘rinadi.</p>
      {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Bu qidiruv bo‘yicha to‘lov topilmadi.</Empty> : <div className="table-scroll"><table><thead><tr><th>Vaqt</th><th>Xona / mehmon</th><th>Summa</th><th>Usul</th><th>Yozuv</th><th>Yashash hisobi</th><th>Amal</th></tr></thead><tbody>{query.data.items.map(payment => <tr key={payment.id}><td>{dateTime(payment.transactionAt)}</td><td><strong>{payment.roomNumber}-xona</strong><small>{payment.primaryGuest || '—'}</small></td><td>{money(payment.amount)}</td><td>{methodNames[payment.method]}</td><td>{transactionNames[payment.status]}</td><td><PaymentBadge status={payment.paymentStatus as Billing['paymentStatus']} /><small>Qoldiq: {money(payment.remainingBalance ?? '0')}</small></td><td><Button variant="outline" onClick={() => setSelection({ stayId: payment.stayId, intent: 'payment' })}>Hisobni ko‘rish</Button></td></tr>)}</tbody></table></div>}
      {query.data && <Pager page={page} total={query.data.total} onChange={setPage} />}
    </section>
    <Drawer open={choose || Boolean(selection)} onOpenChange={open => { if (!open) { setChoose(false); setSelection(null); } }} title={selection ? 'Yashash hisobi va to‘lov' : 'To‘lov uchun yashashni tanlash'} description="Faol yoki qarzdorligi qolgan oldingi yashash hisobini tanlang.">{selection ? <StayAccountContent key={selection.stayId} stayId={selection.stayId} intent="payment" onDone={() => { setChoose(false); setSelection(null); }} /> : <div className="form-stack"><Field label="Xona yoki mehmonni qidirish"><input value={staySearch} maxLength={100} onChange={event => { setStaySearch(event.target.value); setStayPage(1); }} /></Field>
      {stays.isPending ? <Loading /> : stays.error ? <Failure error={stays.error} retry={() => void stays.refetch()} /> : !stays.data.items.length ? <Empty>Yashash topilmadi.</Empty> : <ul className="stay-picker">{stays.data.items.map(stay => <li key={stay.id}><div><strong>{stay.room.number}-xona · {stay.guests.map(({ guest }) => `${guest.lastName} ${guest.firstName}`).join(', ')}</strong><small>{dateTime(stay.actualCheckIn)} · {stay.status === 'ACTIVE' ? 'Faol' : stay.status === 'CHECKED_OUT' ? 'Yakunlangan' : 'Bekor qilingan'}</small><span>Qoldiq: {money(stay.remainingBalance)}</span></div><Button variant="outline" onClick={() => { setChoose(false); setSelection({ stayId: stay.id, intent: 'payment' }); }}>Hisobni tanlash</Button></li>)}</ul>}
      {stays.data && <Pager page={stayPage} total={stays.data.total} onChange={setStayPage} />}
    </div>}</Drawer>
  </>;
}
