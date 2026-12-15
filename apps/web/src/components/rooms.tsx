'use client';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { CircleCheck, Users, Brush, Wrench, Clock3, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { guestRegistrationSchema } from '../lib/guest-validation';
import { categories, cleanliness, dateTime, money, occupancy, type Guest, type Page, type Room, type User } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { refreshHotel, StayAccountContent } from './finance';

import { RoomCleaning } from './housekeeping';
import { GuestForm } from './guest-register';
import { CheckInPricing, hotelArrival, useCheckInPricing } from './check-in-pricing';

const schema = z.object({ departureDate: z.iso.date({ error: 'Ketish sanasini tanlang' }), notes: z.string().max(2000, 'Izoh 2000 belgidan oshmasin') });
export function CheckIn({ room, onSaved, initialGuest }: { room: Room; onSaved: (stayId?: string) => void; initialGuest?: Guest }) {
  const client = useQueryClient();
  const pricing = useCheckInPricing(room.nightlyRate);
  const [search, setSearch] = useState('');
  const [guests, setGuests] = useState<Guest[]>(initialGuest ? [initialGuest] : []);
  const [primary, setPrimary] = useState(initialGuest?.id ?? '');
  const { register, handleSubmit, watch, formState: { errors } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { departureDate: '', notes: '' } });
  const query = useQuery({ queryKey: ['guests', 'allocation', search], queryFn: () => api<Page<Guest>>(`/guests?search=${encodeURIComponent(search)}&pageSize=20`) });
  const save = useMutation({ mutationFn: (data: z.infer<typeof schema>) => api<{ id: string }>('/stays/check-in', 'POST', { ...data, nightlyRate: pricing.rate, roomId: room.id, guestIds: guests.map(guest => guest.id), primaryGuestId: primary }),
    onSuccess: async stay => { await refreshHotel(client); toast.success('Mehmonlar joylashtirildi'); onSaved(stay.id); },
    onError: (error: Error) => toast.error(error.message),
  });
  return <form className="form-stack" noValidate onSubmit={handleSubmit(data => { if (!guests.length || !primary) { toast.error('Asosiy mehmonni tanlang'); return; } if (pricing.validate()) save.mutate(data); })}>
    <h3>{room.number}-xonaga joylashtirish</h3><p>{room.capacity} kishilik</p><Field label="Kelish sanasi"><input readOnly value={hotelArrival(pricing.arrival)} /></Field>
    <Field label="Mehmonni qidirish"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Ism yoki pasport" /></Field>
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Mehmon topilmadi. Avval Mijozlar bo‘limida ro‘yxatga oling.</Empty> : <div className="guest-picker">{query.data.items.map(guest => {
      const checked = guests.some(value => value.id === guest.id);
      return <label key={guest.id}><input type="checkbox" checked={checked} disabled={!checked && guests.length >= room.capacity} onChange={() => {
        if (checked) { setGuests(value => value.filter(item => item.id !== guest.id)); if (primary === guest.id) setPrimary(''); }
        else { setGuests(value => [...value, guest]); if (!primary) setPrimary(guest.id); }
      }} /><span>{guest.lastName} {guest.firstName}<small>{guest.passportSeries} {guest.passportNumber}</small></span></label>;
    })}</div>}
    {guests.length > 0 && <fieldset className="primary-picker"><legend>Asosiy mehmon · {guests.length} / {room.capacity} kishi</legend>{guests.map(guest => <label key={guest.id}><input type="radio" name="primaryGuest" checked={primary === guest.id} onChange={() => setPrimary(guest.id)} />{guest.lastName} {guest.firstName}</label>)}</fieldset>}
    <Field label="Ketish sanasi" error={errors.departureDate?.message}><input type="date" {...register('departureDate')} /></Field><p className="helper">Standart ketish vaqti — Toshkent vaqti bilan 12:00.</p>
    <CheckInPricing defaultRate={room.nightlyRate} rate={pricing.rate} onChange={pricing.setRate} error={pricing.error} departureDate={watch('departureDate')} arrival={pricing.arrival} />
    <Field label="Izoh (ixtiyoriy)"><textarea {...register('notes')} rows={3} /></Field>
    {save.error && <p role="alert" className="field-error">{save.error.message}</p>}<Button type="submit" disabled={save.isPending || !guests.length}>{save.isPending ? 'Joylashtirilmoqda…' : 'Joylashtirishni tasdiqlash'}</Button>
  </form>;
}

const arrivingSchema = guestRegistrationSchema.extend({ departureDate: z.iso.date({ error: 'Ketish sanasini tanlang' }), notes: z.string().max(2000) });
function RoomRegistration({ room, onSaved }: { room: Room; onSaved: (stayId?: string) => void }) {
  const [mode, setMode] = useState('new');
  const pricing = useCheckInPricing(room.nightlyRate);
  const arrival = pricing.arrival;
  const [companions, setCompanions] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [locked, setLocked] = useState(false);
  const attempt = useRef<Record<string, unknown> | null>(null);
  const client = useQueryClient();
  const form = useForm<z.infer<typeof arrivingSchema>>({ resolver: zodResolver(arrivingSchema), defaultValues: { firstName: '', lastName: '', middleName: '', passportSeries: '', passportNumber: '', nationality: '', phone: '', departureDate: '', notes: '' } });
  const people = useQuery({ queryKey: ['guests', 'companions', search], queryFn: () => api<Page<Guest>>(`/guests?search=${encodeURIComponent(search)}`), enabled: room.capacity > 1 });
  const save = useMutation({ mutationFn: (values: z.infer<typeof arrivingSchema>) => { const { departureDate, notes, ...guest } = values; attempt.current ??= { roomId: room.id, guest, additionalGuestIds: companions, departureDate, notes, requestKey: crypto.randomUUID(), nightlyRate: pricing.rate }; setLocked(true); return api<{ id: string }>('/stays/register-and-check-in', 'POST', attempt.current); },
    onSuccess: async stay => { await refreshHotel(client); toast.success(`${room.number}-xonaga ro‘yxatga olindi va joylashtirildi`); onSaved(stay.id); },
    onError: (error: Error) => { if (error instanceof ApiError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status)) { attempt.current = null; setLocked(false); } },
  });
  const date = form.watch('departureDate');
  return <div className="form-stack"><h3>{room.number}-xonaga joylashtirish</h3><div className="row-actions"><Button variant={mode === 'new' ? 'default' : 'outline'} disabled={locked} onClick={() => setMode('new')}>Yangi mehmonni ro‘yxatga olish</Button><Button variant={mode === 'existing' ? 'default' : 'outline'} disabled={locked} onClick={() => setMode('existing')}>Mavjud mehmonni tanlash</Button></div>{mode === 'existing' ? <CheckIn room={room} onSaved={onSaved} /> : <form className="form-stack" noValidate onSubmit={form.handleSubmit(values => { if (pricing.validate()) save.mutate(values); })}>
    <fieldset disabled={locked} className="form-stack" style={{ border: 0, padding: 0, margin: 0 }}><Field label="Tanlangan xona"><input readOnly value={`${room.number}-xona`} /></Field><div className="form-grid">{[['lastName', 'Familiya'], ['firstName', 'Ism'], ['middleName', 'Otasining ismi'], ['passportSeries', 'Pasport seriyasi'], ['passportNumber', 'Pasport raqami'], ['nationality', 'Fuqarolik'], ['phone', 'Telefon (ixtiyoriy)']].map(([key, label]) => <Field key={key} label={label!} error={form.formState.errors[key as keyof z.infer<typeof arrivingSchema>]?.message}><input autoComplete="off" maxLength={key === 'passportSeries' ? 20 : key === 'passportNumber' || key === 'phone' ? 30 : 100} {...form.register(key as keyof z.infer<typeof arrivingSchema>)} /></Field>)}</div>
    <Field label="Kelish sanasi"><input readOnly value={hotelArrival(arrival)} /></Field><p className="helper">Haqiqiy kelish vaqti serverda joylashtirish tasdiqlanganda qayd etiladi.</p><Field label="Ketish sanasi" error={form.formState.errors.departureDate?.message}><input type="date" {...form.register('departureDate')} /></Field><p className="helper">Ketish vaqti 12:00 · Asia/Tashkent. Rejadagi sana avtomatik checkout qilmaydi.</p><CheckInPricing defaultRate={room.nightlyRate} rate={pricing.rate} onChange={pricing.setRate} error={pricing.error} departureDate={date} arrival={arrival} />
    {room.capacity > 1 && <><Field label="Qo‘shimcha ro‘yxatdagi mehmonni qidirish"><input value={search} onChange={event => setSearch(event.target.value)} /></Field>{people.error && <Failure error={people.error} retry={() => void people.refetch()} />}<div className="guest-picker">{people.data?.items.map(guest => <label key={guest.id}><input type="checkbox" checked={companions.includes(guest.id)} disabled={!companions.includes(guest.id) && companions.length >= room.capacity - 1} onChange={event => setCompanions(current => event.target.checked ? [...current, guest.id] : current.filter(id => id !== guest.id))} /><span>{guest.lastName} {guest.firstName}</span></label>)}</div></>}
    <Field label="Izoh (ixtiyoriy)"><textarea rows={3} {...form.register('notes')} /></Field></fieldset>{save.error && <p role="alert" className="field-error">{save.error.message}{locked && ' Javob nomaʼlum. Shu tugma orqali ayni so‘rovni qayta tekshiring.'}</p>}<Button type="submit" disabled={save.isPending}>{save.isPending ? 'Joylashtirilmoqda…' : 'Ro‘yxatga olish va xonaga joylashtirish'}</Button>
  </form>}</div>;
}


function roomState(room: Room) {
  if (!room.sellable || room.occupancy === 'OUT_OF_SERVICE') return 'restricted';
  if (room.occupancy === 'OCCUPIED') return 'occupied';
  if (room.cleanliness === 'CLEANING') return 'cleaning';
  if (room.cleanliness === 'DIRTY') return 'dirty';
  if (room.cleanliness === 'INSPECTION') return 'inspection';
  return 'ready';
}
function roomLabel(room: Room) { return ({ restricted: room.sellable ? 'Xizmatdan tashqari' : 'Xodimlar xonasi', occupied: 'Band', cleaning: 'Tozalanmoqda', dirty: 'Tozalash kerak', inspection: 'Tekshiruv talab qilinadi', ready: 'Bo‘sh — tayyor' })[roomState(room)]; }
function roomIcon(room: Room) { const Icon = ({ restricted: Wrench, occupied: Users, cleaning: Brush, dirty: Brush, inspection: ShieldCheck, ready: CircleCheck })[roomState(room)] ?? Clock3; return <Icon size={18} aria-hidden="true" />; }

export function Rooms({ user, initialRoomId }: { user: User; initialRoomId?: string }) {
  const client = useQueryClient();
  const [selected, setSelected] = useState<string | undefined>(initialRoomId);
  const [editingGuest, setEditingGuest] = useState<Guest>();
  const [recentCheckIn, setRecentCheckIn] = useState<string>();
  const [guestDirty, setGuestDirty] = useState(false);
  const [mode, setMode] = useState<'detail' | 'checkin' | 'edit' | 'payment' | 'checkout'>('detail');
  const [rate, setRate] = useState('');
  const [editVersion, setEditVersion] = useState(0);
  const [originalRate, setOriginalRate] = useState('');
  const [condition, setCondition] = useState('');
  const [restrictionReason, setRestrictionReason] = useState('');
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<Room[]>('/rooms'), refetchInterval: 10000 });
  const detail = useQuery({ queryKey: ['rooms', selected], queryFn: () => api<Room>(`/rooms/${selected}`), enabled: Boolean(selected), refetchInterval: 10000 });
  const save = useMutation({ mutationFn: () => api(`/rooms/${selected}`, 'PATCH', { expectedVersion: editVersion, ...(rate !== originalRate ? { nightlyRate: rate } : {}), ...(condition ? { occupancy: condition, restrictionReason } : {}) }),
    onSuccess: async () => { await refreshHotel(client); setMode('detail'); toast.success('Xona maʼlumotlari saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  const active = detail.data?.stays.find(stay => stay.status === 'ACTIVE');
  return <>
    <div className="page-heading"><div><h1>Xonalar</h1><p>22 ta xona · holat va tozalik alohida ko‘rsatiladi</p></div></div>
    <section className="legend" aria-label="Xona belgilari"><div><strong>Bandlik:</strong>{Object.entries(occupancy).map(([key, text]) => <span key={key} className={`status occupancy-${key}`}>{text}</span>)}</div><div><strong>Tozalik:</strong>{Object.entries(cleanliness).map(([key, text]) => <span key={key} className={`status cleaning-${key}`}>{text}</span>)}</div><div><strong>Toifa:</strong>{Object.entries(categories).map(([key, text]) => <span key={key} className={`category-key category-${key}`}>{text}</span>)}</div></section>
    {rooms.isPending ? <Loading /> : rooms.error ? <Failure error={rooms.error} retry={() => void rooms.refetch()} /> : [1, 2].map(floor => <section key={floor} className="floor"><h2>{floor}-qavat</h2><div className="room-grid">{rooms.data.filter(room => room.floor === floor).map(room => <button key={room.id} data-room-state={roomState(room)} className={`room-tile category-${room.category} room-state-${roomState(room)}`} onClick={() => { setSelected(room.id); setMode(room.sellable && room.occupancy === 'VACANT' && room.cleanliness === 'CLEAN' ? 'checkin' : 'detail'); }} aria-label={`${room.number}-xona, ${categories[room.category]}, ${occupancy[room.occupancy]}, ${cleanliness[room.cleanliness]}`}>
      <div className="room-number"><strong>{room.number}</strong><span>{room.capacity} kishi</span></div><span className="room-category">{categories[room.category]}</span>{room.sellable && <small>{room.nightlyRate === '0' ? 'Standart narx sozlanmagan' : money(room.nightlyRate) + ' / tun'}</small>}<span className="room-primary-status">{roomIcon(room)}{roomLabel(room)}</span><span className={`status occupancy-${room.occupancy}`}>{occupancy[room.occupancy]}</span><span className={`status cleaning-${room.cleanliness}`}>{cleanliness[room.cleanliness]}</span>
      {room.stays[0]?.guests?.find(person => person.isPrimary) && <span className="room-guest">{room.stays[0].guests.find(person => person.isPrimary)!.guest.lastName} {room.stays[0].guests.find(person => person.isPrimary)!.guest.firstName}<small>Ketish: {dateTime(room.stays[0].plannedCheckOut)}</small></span>}{room.cleanliness === 'DIRTY' && <small>To‘liq tozalash kutilmoqda</small>}{room.occupancy === 'OUT_OF_SERVICE' && <small>{room.restrictionReason ?? 'Cheklov sababi qayd etilmagan. Administrator tekshirishi kerak.'}</small>}{room.cleaningTasks?.[0] && <small>{room.cleaningTasks[0].status === 'IN_PROGRESS' ? 'Bajarilmoqda' : 'Kutilmoqda'} · {room.cleaningTasks[0].assignedTo?.employeeProfile?.displayName ?? room.cleaningTasks[0].assignedTo?.username ?? 'Xodim biriktirilmagan'}</small>}
    </button>)}</div></section>)}
    <Drawer open={Boolean(selected)} onOpenChange={open => { if (!open && (!guestDirty || window.confirm('Saqlanmagan o‘zgarishlar bor. Saqlamasdan yopasizmi?'))) { setSelected(undefined); setEditingGuest(undefined); setGuestDirty(false); } }} title={detail.data ? `${detail.data.number}-xona` : 'Xona maʼlumotlari'}>
      {detail.isPending ? <Loading /> : detail.error ? <Failure error={detail.error} retry={() => void detail.refetch()} /> : detail.data && (editingGuest ? <GuestForm guest={editingGuest} onDirty={setGuestDirty} onSaved={() => { setEditingGuest(undefined); setGuestDirty(false); }} /> : (mode === 'payment' || mode === 'checkout') && active ? <div className="form-stack"><StayAccountContent key={`${active.id}:${mode}`} stayId={active.id} intent={mode} onDone={() => setMode('detail')} /><Button variant="outline" onClick={() => setMode('detail')}>Xona maʼlumotlariga qaytish</Button></div> : mode === 'checkin' ? <div className="form-stack"><RoomRegistration room={detail.data} onSaved={stayId => { setRecentCheckIn(stayId); setMode('detail'); }} /><Button variant="outline" onClick={() => setMode('detail')}>Xona maʼlumotlariga qaytish</Button><RoomCleaning roomId={detail.data.id} user={user} /></div> : mode === 'edit' ? <form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
        <Field label="Standart bir kechalik narx"><input readOnly={!detail.data.sellable} inputMode="numeric" pattern="[0-9]+" required maxLength={16} value={rate} onChange={event => setRate(event.target.value)} /></Field>
        {!active && <Field label="Bandlik holati"><select value={condition} onChange={event => setCondition(event.target.value)}><option value="">O‘zgartirmaslik</option><option value="VACANT">Bo‘sh</option><option value="OUT_OF_SERVICE">Xizmatdan tashqari</option></select></Field>}
        {condition && <><Field label="Cheklov yoki uni olib tashlash sababi"><textarea required minLength={3} maxLength={500} value={restrictionReason} onChange={event => setRestrictionReason(event.target.value)} /></Field><p className="notice">Bandlikni faqat maʼmuriy cheklov uchun o‘zgartiring. Oddiy checkout xonani avtomatik bo‘shatadi; tozalik alohida saqlanadi.</p></>}<Button disabled={save.isPending} type="submit">Xonani saqlash</Button><Button variant="outline" type="button" onClick={() => { if ((rate === detail.data.nightlyRate && !condition) || window.confirm('Xona tahrirlarini saqlamasdan qaytasizmi? Yashash va bandlik o‘zgarmaydi.')) setMode('detail'); }}>O‘zgarishlarni saqlamasdan qaytish</Button><p className="helper">Bu amal faqat tahrirni yopadi. Mehmonni chiqarish uchun haqiqiy ketishni alohida tasdiqlang.</p>
      </form> : <div className="form-stack">
        {detail.data.occupancy === 'OUT_OF_SERVICE' && <p role="alert" className="notice">Maʼmuriy cheklov: Xizmatdan tashqari. {rooms.data?.find(room => room.id === selected)?.restrictionReason ?? 'Sabab qayd etilmagan.'} Tozalash va joylashtirish bloklangan. Administrator tekshirishi kerak.</p>}<dl className="detail-list"><div><dt>Toifa</dt><dd>{categories[detail.data.category]}</dd></div><div><dt>Bandlik</dt><dd>{occupancy[detail.data.occupancy]}</dd></div><div><dt>Tozalik</dt><dd>{cleanliness[detail.data.cleanliness]}</dd></div><div><dt>Bir tun</dt><dd>{money(detail.data.nightlyRate)}</dd></div></dl>
        {active ? <section><h3>Faol yashash</h3>{active.guests.map(({ guest, isPrimary }) => <p key={guest.id}>{guest.lastName} {guest.firstName}{isPrimary ? ' · asosiy mehmon' : ''}</p>)}<p>Kelish: {dateTime(active.actualCheckIn)}</p><p>Rejadagi ketish: {dateTime(active.plannedCheckOut)}</p><p>Jami: {money(active.totalAmount)}</p><p className="helper">Rejadagi ketish xonani avtomatik bo‘shatmaydi.</p></section> : <p>Faol yashash mavjud emas.</p>}
        {detail.data.sellable && detail.data.occupancy === 'VACANT' && detail.data.cleanliness === 'CLEAN' && <Button onClick={() => setMode('checkin')}>Mehmon joylashtirish</Button>}
        {active && <><div className="row-actions"><Button variant="outline" onClick={() => setMode('payment')}>Hisob va to‘lovlar</Button><Button onClick={() => setMode('checkout')}>Ketishni tasdiqlash</Button></div><h3>Mehmon maʼlumotlari</h3>{active.guests.map(({ guest }) => <Button key={guest.id} variant="outline" onClick={() => setEditingGuest(guest)}>{active.guests.length === 1 ? 'Mehmon maʼlumotlarini tahrirlash' : `${guest.lastName} maʼlumotlarini tahrirlash`}</Button>)}<Button variant="ghost" onClick={() => window.dispatchEvent(new CustomEvent('hotelos:navigate', { detail: 'stays' }))}>Yashash maʼlumotlarini ochish</Button><Button variant="ghost" onClick={() => window.dispatchEvent(new CustomEvent('hotelos:navigate', { detail: 'dashboard' }))}>Ketish bildirishnomalarini ko‘rish</Button></>}
        {!active && detail.data.cleanliness === 'DIRTY' && <p className="notice">Xona yangi mehmon uchun tayyor emas. To‘liq tozalash talab qilinadi.</p>}
        {!active && detail.data.occupancy === 'OCCUPIED' && <p className="notice" role="alert">Bandlik va yashash yozuvi mos emas. Yangi mehmon joylashtirmang. Administrator asl yashash va audit tarixini tekshirishi kerak; avtomatik tiklash mavjud emas.</p>}
        {active && recentCheckIn === active.id && <section className="form-stack"><h3>Joylashtirish yakunlandi · to‘lov</h3><p className="helper">To‘lov ixtiyoriy. Faqat haqiqatda qabul qilingan summani tasdiqlang; to‘lamasdan davom etsangiz, qarzdorlik saqlanadi.</p><StayAccountContent stayId={active.id} intent="payment" checkIn onDone={() => setRecentCheckIn(undefined)} /></section>}
        <RoomCleaning roomId={detail.data.id} user={user} />
        {user.role === 'ADMIN' && <Button variant="outline" onClick={() => { setRate(detail.data.nightlyRate); setOriginalRate(detail.data.nightlyRate); setEditVersion(detail.data.version); setCondition(''); setRestrictionReason(''); setMode('edit'); }}>Maʼlumotlarni o‘zgartirish</Button>}
      </div>)}
    </Drawer>
  </>;
}
