'use client';
import { StayDocuments } from './documents';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowDown, ArrowUp, Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { dateTime, type Guest, type Page } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { refreshHotel } from './finance';
import { CheckIn } from './rooms';
import type { Room } from '../lib/types';

import { guestRegistrationSchema as schema } from '../lib/guest-validation';

type GuestFormValues = z.infer<typeof schema>;

export function GuestForm({ guest, onSaved, onDirty }: { guest?: Guest; onSaved: (guest: Guest, allocate: boolean) => void; onDirty?: (dirty: boolean) => void }) {
  const client = useQueryClient();
  const [allocate, setAllocate] = useState(false);
  const { register, handleSubmit, formState: { errors, isDirty } } = useForm<GuestFormValues>({ resolver: zodResolver(schema),
    defaultValues: { firstName: guest?.firstName ?? '', lastName: guest?.lastName ?? '', middleName: guest?.middleName ?? '',
      passportSeries: guest?.passportSeries ?? '', passportNumber: guest?.passportNumber ?? '', nationality: guest?.nationality ?? '', phone: guest?.phone ?? '' } });
  useEffect(() => { onDirty?.(isDirty); }, [isDirty, onDirty]);
  const save = useMutation({ mutationFn: (body: GuestFormValues) => api<Guest>(`/guests${guest ? `/${guest.id}` : ''}`, guest ? 'PATCH' : 'POST', body),
    onSuccess: async result => { await refreshHotel(client); onDirty?.(false); toast.success('Mehmon maʼlumotlari saqlandi'); onSaved(result, allocate); },
    onError: (error: Error) => toast.error(error.message),
  });
  const fields = [['lastName', 'Familiya'], ['firstName', 'Ism'], ['middleName', 'Otasining ismi'], ['nationality', 'Fuqarolik'], ['passportSeries', 'Pasport seriyasi'], ['passportNumber', 'Pasport raqami'], ['phone', 'Telefon (ixtiyoriy)']] as const;
  return <form onSubmit={handleSubmit(values => save.mutate(values))} className="form-stack" noValidate>
    <div className="form-grid">{fields.map(([key, label]) => <Field key={key} label={label} error={errors[key]?.message}>
      <input {...register(key)} aria-invalid={Boolean(errors[key])} autoComplete="off" maxLength={key === 'passportNumber' || key === 'phone' ? 30 : key === 'passportSeries' ? 20 : 100} />
    </Field>)}</div>
    <p className="helper">Pasport maʼlumotlari faqat administrator va qabulxona xodimlariga ko‘rinadi.</p>
    {guest && <p className="helper">Profil tahriri avvalgi yashash, to‘lov va berilgan hujjatlarni o‘zgartirmaydi.</p>}
    {save.error && <p role="alert" className="field-error">{save.error.message}</p>}
    {!guest && <p className="notice">Mehmon profili xonani band qilmaydi. Joylashtirish uchun keyingi bosqichda xona va ketish sanasini tasdiqlang.</p>}
    <div className="row-actions"><Button type="submit" disabled={save.isPending} onClick={() => setAllocate(false)}>{save.isPending ? 'Saqlanmoqda…' : 'Mehmonni saqlash'}</Button>{!guest && <Button type="submit" variant="outline" disabled={save.isPending} onClick={() => setAllocate(true)}>Saqlash va xonaga joylashtirish</Button>}</div>
  </form>;
}

export function GuestRegister() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sorting, setSorting] = useState<SortingState>([{ id: 'lastName', desc: false }]);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [panel, setPanel] = useState<'new' | 'edit' | 'history' | 'allocate' | null>(null);
  const [selected, setSelected] = useState<Guest>();
  const [dirty, setDirty] = useState(false);
  const [roomId, setRoom] = useState('');
  const rooms = useQuery({ queryKey: ['rooms', 'available'], queryFn: () => api<Room[]>('/rooms?occupancy=VACANT&cleanliness=CLEAN'), enabled: panel === 'allocate' });
  useEffect(() => { const timer = setTimeout(() => { setDebounced(search); setPage(1); }, 250); return () => clearTimeout(timer); }, [search]);
  const queryString = new URLSearchParams({ search: debounced, page: String(page), pageSize: String(pageSize), sort: sorting[0]?.id ?? 'lastName', direction: sorting[0]?.desc ? 'desc' : 'asc', ...filters }).toString();
  const query = useQuery({ queryKey: ['guests', queryString], queryFn: () => api<Page<Guest>>(`/guests?${queryString}`) });
  const history = useQuery({ queryKey: ['guests', 'history', selected?.id], queryFn: () => api<Guest>(`/guests/${selected!.id}`), enabled: panel === 'history' && Boolean(selected) });
  const columns = useMemo<ColumnDef<Guest>[]>(() => [
    { accessorKey: 'lastName', header: 'Mehmon', cell: ({ row }) => { const stay = row.original.stays?.find(item => item.stay.status === 'ACTIVE')?.stay; return <div className="guest-identity"><strong>{row.original.lastName} {row.original.firstName}</strong><small>{row.original.middleName}</small>{stay && <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('hotelos:room', { detail: stay.room.id }))}>{stay.room.number}-xona · Band</Button>}</div>; } },
    { accessorKey: 'passportNumber', header: 'Pasport', cell: ({ row }) => <span className="tabular-nums">{row.original.passportSeries} {row.original.passportNumber}</span> },
    { accessorKey: 'nationality', header: 'Fuqarolik' },
    { accessorKey: 'phone', header: 'Telefon', cell: ({ getValue }) => getValue<string>() || '—' },
    { accessorKey: 'createdAt', header: 'Ro‘yxatga olingan', cell: ({ getValue }) => dateTime(getValue<string>()) },
    { id: 'actions', header: 'Amallar', enableSorting: false, cell: ({ row }) => <div className="row-actions">
      <Button variant="ghost" onClick={() => { setSelected(row.original); setPanel('history'); }} aria-label={`${row.original.lastName} tarixini ko‘rish`}>Tarix</Button>
      <Button variant="outline" onClick={() => { setSelected(row.original); setPanel('edit'); }} aria-label={`${row.original.lastName} maʼlumotlarini tahrirlash`}>Tahrirlash</Button>
      {!row.original.stays?.some(item => item.stay.status === 'ACTIVE') && <Button variant="ghost" onClick={() => { setSelected(row.original); setRoom(''); setPanel('allocate'); }}>Xonaga joylashtirish</Button>}
    </div> },
  ], []);
  const table = useReactTable({ data: query.data?.items ?? [], columns, getRowId: row => row.id, getCoreRowModel: getCoreRowModel(), manualSorting: true,
    state: { sorting }, onSortingChange: update => { setSorting(update); setPage(1); }, enableSortingRemoval: false });
  const totalPages = Math.max(1, Math.ceil((query.data?.total ?? 0) / pageSize));
  return <>
    <div className="page-heading"><div><h1>Mijozlar</h1><p>Mehmonlar ro‘yxati va yashash tarixi</p></div><Button onClick={() => { setSelected(undefined); setPanel('new'); }}><Plus size={18} aria-hidden="true" /> Mehmon qo‘shish</Button></div>
    <section className="workspace" aria-label="Mehmonlar ro‘yxati">
      <div className="table-toolbar"><label className="search-field"><Search size={18} aria-hidden="true" /><input aria-label="Ism yoki pasport bo‘yicha qidirish" placeholder="Ism yoki pasport bo‘yicha qidirish" value={search} onChange={event => setSearch(event.target.value)} /></label><span className="result-count" aria-live="polite">{query.data ? `${query.data.total} mehmon` : 'Yuklanmoqda…'}</span></div>
      <details className="filters"><summary>Ustunlar bo‘yicha saralash</summary><div className="filter-grid">{[
        ['firstName', 'Ism'], ['lastName', 'Familiya'], ['middleName', 'Otasining ismi'], ['passportSeries', 'Pasport seriyasi'], ['passportNumber', 'Pasport raqami'], ['nationality', 'Fuqarolik'], ['phone', 'Telefon'],
      ].map(([key, label]) => <Field key={key} label={label!}><input value={filters[key!] ?? ''} onChange={event => { setFilters(value => ({ ...value, [key!]: event.target.value })); setPage(1); }} /></Field>)}{[['createdFrom', 'Ro‘yxat sanasi: dan'], ['createdTo', 'Ro‘yxat sanasi: gacha']].map(([key, label]) => <Field key={key} label={label!}><input type="date" value={filters[key!] ?? ''} onChange={event => { setFilters(value => { const next = { ...value }; if (event.target.value) next[key!] = event.target.value; else delete next[key!]; return next; }); setPage(1); }} /></Field>)}</div></details>
      {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>{search || Object.values(filters).some(Boolean) ? 'Qidiruvga mos mehmon topilmadi.' : 'Hali mehmonlar yo‘q. Mehmon qo‘shish tugmasi orqali ro‘yxatni boshlang.'}</Empty> :
        <div className="table-scroll"><table><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header => <th key={header.id} aria-sort={header.column.getIsSorted() === 'asc' ? 'ascending' : header.column.getIsSorted() === 'desc' ? 'descending' : undefined}>
          {header.column.getCanSort() ? <button className="sort-button" onClick={header.column.getToggleSortingHandler()}>{flexRender(header.column.columnDef.header, header.getContext())}{header.column.getIsSorted() === 'asc' ? <ArrowUp size={14} /> : header.column.getIsSorted() === 'desc' ? <ArrowDown size={14} /> : null}</button> : flexRender(header.column.columnDef.header, header.getContext())}
        </th>)}</tr>)}</thead><tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table></div>}
      <div className="pagination"><label>Har sahifada <select aria-label="Sahifadagi mehmonlar soni" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); setPage(1); }}>{[10, 20, 50].map(size => <option key={size}>{size}</option>)}</select></label><div><span>{page} / {totalPages}</span><Button variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Oldingi</Button><Button variant="outline" disabled={page >= totalPages} onClick={() => setPage(value => value + 1)}>Keyingi</Button></div></div>
    </section>
    <Drawer open={panel !== null} onOpenChange={open => { if (!open && (!dirty || window.confirm('Saqlanmagan o‘zgarishlar bor. Saqlamasdan yopasizmi?'))) { setPanel(null); setDirty(false); } }} title={panel === 'new' ? 'Mehmon qo‘shish' : panel === 'edit' ? 'Mehmonni tahrirlash' : panel === 'allocate' ? 'Xonaga joylashtirish' : 'Yashash tarixi'}>
      {panel === 'new' || panel === 'edit' ? <GuestForm key={selected?.id ?? 'new'} guest={selected} onDirty={setDirty} onSaved={(guest, allocate) => { setDirty(false); setSelected(guest); setRoom(''); setPanel(allocate ? 'allocate' : null); }} /> : panel === 'allocate' ? <div className="form-stack"><p className="notice">Profil saqlandi: {selected?.lastName} {selected?.firstName}. Xona faqat joylashtirish tasdiqlangandan keyin band bo‘ladi.</p><Field label="Joylashtirish uchun xona"><select value={roomId} onChange={event => setRoom(event.target.value)}><option value="">Tayyor xonani tanlang</option>{rooms.data?.filter(room => room.sellable && room.number !== 9).map(room => <option key={room.id} value={room.id}>{room.number}-xona · {room.capacity} kishi</option>)}</select></Field>{rooms.error && <Failure error={rooms.error} retry={() => void rooms.refetch()} />}{rooms.data && !rooms.data.some(room => room.sellable) && <Empty>Hozir tayyor bo‘sh xona yo‘q. Profil saqlangan; keyinroq joylashtirishingiz mumkin.</Empty>}{rooms.data?.find(room => room.id === roomId) && selected && <CheckIn key={roomId} room={rooms.data.find(room => room.id === roomId)!} initialGuest={selected} onSaved={() => setPanel(null)} />}</div> : history.isPending ? <Loading /> : history.error ? <Failure error={history.error} retry={() => void history.refetch()} /> : <>
        <h3>{history.data?.lastName} {history.data?.firstName}</h3>
        <p className="helper">{history.data?.nationality} · {history.data?.phone || 'Telefon kiritilmagan'}. Profil tahriri tarixiy yashash va berilgan hujjatlarni o‘zgartirmaydi.</p>
        {history.data?.stays?.find(item => item.stay.status === 'ACTIVE') && <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('hotelos:room', { detail: history.data!.stays!.find(item => item.stay.status === 'ACTIVE')!.stay.room.id }))}>Band xonani va faol yashashni ochish</Button>}
        {!history.data?.stays?.length ? <Empty>Yashash tarixi hali mavjud emas.</Empty> : <ol className="history-list">{history.data.stays.map(({ stay }) => <li key={stay.id}><strong>{stay.room.number}-xona · {stay.status === 'ACTIVE' ? 'Faol' : stay.status === 'CHECKED_OUT' ? 'Yakunlangan' : 'Bekor qilingan'}</strong><p>{dateTime(stay.actualCheckIn)} — {dateTime(stay.actualCheckOut ?? stay.plannedCheckOut)}</p><small>{stay.actualCheckOut ? 'Haqiqiy ketish' : 'Rejalashtirilgan ketish'}</small><StayDocuments stayId={stay.id} status={stay.status} /></li>)}</ol>}
      </>}
    </Drawer>
  </>;
}
