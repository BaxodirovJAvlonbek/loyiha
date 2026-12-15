'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { cleanliness, dateTime, money, type Page, type Stay } from '../lib/types';
import { Button } from './ui/button';
import { Empty, Failure, Field, Loading } from './common';
import { Pager, PaymentBadge, StayFinanceDialog, type FinanceSelection } from './finance';

import { AutomationStatus } from './automation-status';
import { ReportInbox } from './checkout-reports';
import { BedDouble, Building2, CheckCircle2, Clock3, DoorOpen, Sparkles, Users, Wallet, CalendarDays, Moon, TriangleAlert } from 'lucide-react';
const metricIcons = [Building2, BedDouble, DoorOpen, CheckCircle2, Sparkles, Users, Users, CalendarDays, Moon, Clock3, Wallet];

type Summary = { totalRooms: number; sellableRooms: number; occupiedRooms: number; vacantRooms: number; readyRooms: number; dirtyRooms: number; currentGuests: number; expectedCheckouts: number; stayingGuests: number; overdueDepartures: number; outstandingBalance: string; asOf: string };
type DashboardStay = Stay & { guestCount: number; remainingNights: number };
type Alert = { id: string; type: 'OVERDUE' | 'UNPAID' | 'DIRTY' | 'UNAVAILABLE'; roomNumber: number; stayId?: string; primaryGuest?: string; remainingBalance: string; occurredAt: string };
const alertNames = { OVERDUE: 'Ketish muddati o‘tgan', UNPAID: 'Qarzdorlik', DIRTY: 'Xona iflos', UNAVAILABLE: 'Yangi mehmon uchun tayyor emas' };
const primaryName = (stay: Stay) => {
  const person = stay.guests.find(value => value.isPrimary)?.guest;
  return person ? `${person.lastName} ${person.firstName} ${person.middleName ?? ''}` : 'Asosiy mehmon ko‘rsatilmagan';
};

export function Dashboard() {
  const [search, setSearch] = useState('');
  const [departurePage, setDeparturePage] = useState(1);
  const [stayoverPage, setStayoverPage] = useState(1);
  const [alertPage, setAlertPage] = useState(1);
  const [alertType, setAlertType] = useState('');
  const [selection, setSelection] = useState<FinanceSelection | null>(null);
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: () => api<Summary>('/dashboard/summary'), refetchInterval: 10000 });
  const departures = useQuery({ queryKey: ['dashboard', 'departures', search, departurePage], queryFn: () => api<Page<DashboardStay>>(`/dashboard/departures?search=${encodeURIComponent(search)}&page=${departurePage}`), refetchInterval: 10000 });
  const stayovers = useQuery({ queryKey: ['dashboard', 'stayovers', search, stayoverPage], queryFn: () => api<Page<DashboardStay>>(`/dashboard/stayovers?search=${encodeURIComponent(search)}&page=${stayoverPage}`), refetchInterval: 10000 });
  const alerts = useQuery({ queryKey: ['dashboard', 'alerts', search, alertType, alertPage], queryFn: () => api<Page<Alert>>(`/dashboard/alerts?search=${encodeURIComponent(search)}&page=${alertPage}${alertType ? `&type=${alertType}` : ''}`), refetchInterval: 10000 });
  return <>
    <div className="page-heading"><div><h1>Boshqaruv paneli</h1><p>{summary.data ? `Toshkent vaqti · ${dateTime(summary.data.asOf)}` : 'Bugungi mehmonxona holati'}</p></div><Button variant="outline" onClick={() => { void summary.refetch(); void departures.refetch(); void stayovers.refetch(); void alerts.refetch(); }}>Maʼlumotlarni yangilash</Button></div>
    {summary.isPending ? <Loading /> : summary.error ? <Failure error={summary.error} retry={() => void summary.refetch()} /> : <dl className="kpi-grid" aria-label="Mehmonxona ko‘rsatkichlari">{[
      ['Jami xonalar', summary.data.totalRooms], ['Sotiladigan xonalar', summary.data.sellableRooms], ['Band xonalar', summary.data.occupiedRooms], ['Bo‘sh xonalar', summary.data.vacantRooms], ['Tayyor xonalar', summary.data.readyRooms], ['Iflos xonalar', summary.data.dirtyRooms],
      ['Ro‘yxatdagi mehmonlar', summary.data.currentGuests], ['Bugungi ketishlar', summary.data.expectedCheckouts], ['Qoladigan mehmonlar', summary.data.stayingGuests], ['Muddati o‘tgan ketishlar', summary.data.overdueDepartures], ['Qolgan qarzdorlik', money(summary.data.outstandingBalance)],
    ].map(([label, value], index) => { const Icon = metricIcons[index] ?? TriangleAlert; return <div key={label} className={index === 10 ? 'kpi-money' : ''}><dt><Icon size={17} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>; })}</dl>}
    <p className="helper dashboard-explanation">Mehmonlar soni faol ro‘yxat bo‘yicha hisoblanadi. Haqiqiy ketish tasdiqlanmaguncha xona band qoladi. Qarzdorlikka ketgan mehmonlarning to‘lanmagan hisoblari ham kiradi. Holat har 10 soniyada va amallardan keyin yangilanadi.</p>
    <ReportInbox />
    <AutomationStatus />
    <div className="dashboard-search"><Field label="Xona yoki mehmon bo‘yicha qidirish"><input value={search} onChange={event => { setSearch(event.target.value); setDeparturePage(1); setStayoverPage(1); setAlertPage(1); }} placeholder="Xona raqami yoki ism-familiya" maxLength={100} /></Field></div>
    <section className="dashboard-section" aria-labelledby="departure-heading"><h2 id="departure-heading">Bugungi ketishlar</h2><div className="workspace">
      {departures.isPending ? <Loading /> : departures.error ? <Failure error={departures.error} retry={() => void departures.refetch()} /> : !departures.data.items.length ? <Empty>Bugun ketishi rejalashtirilgan faol yashash topilmadi.</Empty> : <div className="table-scroll"><table><thead><tr><th>Xona</th><th>Asosiy mehmon</th><th>Mehmonlar</th><th>Rejadagi ketish</th><th>To‘lov holati</th><th>Amallar</th></tr></thead><tbody>{departures.data.items.map(stay => <tr key={stay.id}><td><strong>{stay.room.number}</strong></td><td>{primaryName(stay)}</td><td>{stay.guestCount} kishi</td><td>{dateTime(stay.plannedCheckOut)}</td><td><PaymentBadge status={stay.paymentStatus} /><small>Qoldiq: {money(stay.remainingBalance)}</small></td><td><div className="row-actions"><Button variant="outline" onClick={() => setSelection({ stayId: stay.id, intent: 'payment' })}>To‘lov</Button><Button onClick={() => setSelection({ stayId: stay.id, intent: 'checkout' })}>Ketishni tasdiqlash</Button></div></td></tr>)}</tbody></table></div>}
      {departures.data && <Pager page={departurePage} total={departures.data.total} onChange={setDeparturePage} />}</div></section>
    <section className="dashboard-section" aria-labelledby="stayover-heading"><h2 id="stayover-heading">Qoladigan mehmonlar</h2><div className="workspace">
      {stayovers.isPending ? <Loading /> : stayovers.error ? <Failure error={stayovers.error} retry={() => void stayovers.refetch()} /> : !stayovers.data.items.length ? <Empty>Bugundan keyin qoladigan faol yashash topilmadi.</Empty> : <div className="table-scroll"><table><thead><tr><th>Xona</th><th>Asosiy mehmon</th><th>Kelish</th><th>Rejadagi ketish</th><th>Qolgan tunlar</th><th>Mehmonlar</th><th>Tozalik</th></tr></thead><tbody>{stayovers.data.items.map(stay => <tr key={stay.id}><td><strong>{stay.room.number}</strong></td><td>{primaryName(stay)}</td><td>{dateTime(stay.actualCheckIn)}</td><td>{dateTime(stay.plannedCheckOut)}</td><td>{stay.remainingNights}</td><td>{stay.guestCount} kishi</td><td><span className={`status cleaning-${stay.room.cleanliness}`}>{cleanliness[stay.room.cleanliness]}</span></td></tr>)}</tbody></table></div>}
      {stayovers.data && <Pager page={stayoverPage} total={stayovers.data.total} onChange={setStayoverPage} />}</div></section>
    <section className="dashboard-section" aria-labelledby="alerts-heading"><div className="section-heading"><h2 id="alerts-heading">Ogohlantirishlar</h2><Field label="Ogohlantirish turi"><select value={alertType} onChange={event => { setAlertType(event.target.value); setAlertPage(1); }}><option value="">Barcha turlar</option>{Object.entries(alertNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></Field></div><div className="workspace">
      {alerts.isPending ? <Loading /> : alerts.error ? <Failure error={alerts.error} retry={() => void alerts.refetch()} /> : !alerts.data.items.length ? <Empty>Bu qidiruv bo‘yicha ogohlantirish yo‘q.</Empty> : <div className="table-scroll"><table><thead><tr><th>Ogohlantirish</th><th>Xona</th><th>Asosiy mehmon</th><th>Maʼlumot</th><th>Amal</th></tr></thead><tbody>{alerts.data.items.map(alert => <tr key={alert.id}><td>{alertNames[alert.type]}</td><td>{alert.roomNumber}</td><td>{alert.primaryGuest || '—'}</td><td>{alert.type === 'UNPAID' ? money(alert.remainingBalance) : alert.type === 'OVERDUE' ? dateTime(alert.occurredAt) : alert.type === 'DIRTY' ? 'Tozalash talab qilinadi' : 'Bandlik, tozalik yoki sotilish holatini tekshiring'}</td><td>{alert.stayId && ['OVERDUE', 'UNPAID'].includes(alert.type) ? <Button variant="outline" onClick={() => setSelection({ stayId: alert.stayId!, intent: alert.type === 'OVERDUE' ? 'checkout' : 'payment' })}>{alert.type === 'OVERDUE' ? 'Ketishni tekshirish' : 'To‘lovni ko‘rish'}</Button> : '—'}</td></tr>)}</tbody></table></div>}
      {alerts.data && <Pager page={alertPage} total={alerts.data.total} onChange={setAlertPage} />}</div></section>
    <StayFinanceDialog selection={selection} onClose={() => setSelection(null)} />
  </>;
}
