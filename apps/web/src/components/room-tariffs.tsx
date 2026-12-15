'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { categories, cleanliness, money, occupancy, type TariffRoom } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { UZSInput, validNightlyRate } from './check-in-pricing';
import { refreshHotel } from './finance';

type Group = { id: string; title: string; numbers: number[]; roomIds: string[]; currentRate: string | null; configured: number };
type Snapshot = { rooms: TariffRoom[]; groups: Group[]; summary: { physical: number; sellable: number; configured: number; unconfigured: number; groups: number; theoreticalRevenue: string } };
type Change = { roomId: string; expectedVersion: number; nightlyRate: string };
type Input = { operation: 'BULK' | 'INDIVIDUAL'; groupIds: string[]; changes: Change[] };
type Preview = { changes: (Change & { number: number; previousRate: string })[] };
type Draft = { value: string; rooms: TariffRoom[] };
const changedDraft = (draft: Draft) => !validNightlyRate(draft.value) || draft.rooms.some(room => BigInt(room.nightlyRate) !== BigInt(draft.value));

export function RoomTariffs() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['room-tariffs'], queryFn: () => api<Snapshot>('/room-tariffs'), refetchInterval: 10000 });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [individual, setIndividual] = useState<Draft | null>(null);
  const [review, setReview] = useState<{ input: Input; result: Preview } | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('groups');
  const [search, setSearch] = useState(''); const [groupFilter, setGroupFilter] = useState(''); const [priceFilter, setPriceFilter] = useState(''); const [floorFilter, setFloorFilter] = useState('');
  const dirty = Object.values(drafts).some(changedDraft) || Boolean(individual && changedDraft(individual));
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const leave = (event: Event) => { if (!window.confirm('Saqlanmagan tarif o‘zgarishlari bor. Saqlamasdan chiqasizmi?')) event.preventDefault(); };
    window.addEventListener('beforeunload', unload); window.addEventListener('hotelos:before-navigate', leave);
    return () => { window.removeEventListener('beforeunload', unload); window.removeEventListener('hotelos:before-navigate', leave); };
  }, [dirty]);
  const inspect = useMutation({ mutationFn: async (input: Input) => ({ input, result: await api<Preview>('/room-tariffs/preview', 'POST', input) }), onSuccess: setReview, onError: (cause: Error) => setError(cause.message) });
  const save = useMutation({ mutationFn: (input: Input) => api<{ changed: number }>('/room-tariffs/apply', 'POST', { ...input, confirm: true }), onSuccess: async (result, input) => {
    setDrafts(current => Object.fromEntries(Object.entries(current).filter(([id]) => !input.groupIds.includes(id))));
    if (input.operation === 'INDIVIDUAL') setIndividual(null);
    setReview(null); setError(''); await refreshHotel(client); toast.success(`${result.changed} xonaning tarifi saqlandi`);
  }, onError: (cause: Error) => { setError(cause.message); toast.error(cause.message); } });
  const busy = inspect.isPending || save.isPending;
  const startReview = (operation: Input['operation'], entries: [string, Draft][]) => {
    setError(''); const edited = entries.filter(([, draft]) => changedDraft(draft));
    if (!edited.length) { setError('Avval yangi tarif kiriting'); return; }
    if (edited.some(([, draft]) => !validNightlyRate(draft.value))) { setError('Musbat butun UZS narxini kiriting. Eng ko‘pi 1 000 000 000 000 000 so‘m.'); return; }
    inspect.mutate({ operation, groupIds: operation === 'BULK' ? edited.map(([id]) => id) : [], changes: edited.flatMap(([, draft]) => draft.rooms.map(room => ({ roomId: room.id, expectedVersion: room.version, nightlyRate: draft.value }))) });
  };
  const reset = async () => { if (dirty && !window.confirm('Saqlanmagan tariflarni bekor qilib, joriy qiymatlarni yuklaysizmi?')) return; setDrafts({}); setIndividual(null); setReview(null); setError(''); await query.refetch(); };
  const closeIndividual = () => { if (busy) return; if (individual && changedDraft(individual) && !window.confirm('Bu xonaning saqlanmagan tarifini bekor qilasizmi?')) return; setIndividual(null); };
  const data = query.data;
  if (query.isPending) return <Loading />;
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />;
  if (!data) return null;
  const rows = data.rooms.filter(room => (!search || String(room.number).includes(search.trim())) && (!groupFilter || data.groups.find(group => group.id === groupFilter)?.roomIds.includes(room.id)) && (!floorFilter || String(room.floor) === floorFilter) && (!priceFilter || (priceFilter === 'configured' ? room.nightlyRate !== '0' : room.nightlyRate === '0')));
  const previewChanges = review?.result.changes.filter(change => change.previousRate !== change.nightlyRate) ?? [];
  return <>
    <div className="page-heading"><div><h1>Xonalar tariflari</h1><p>Xonalarning standart bir kechalik narxlarini boshqarish</p></div><Button disabled={busy} variant="outline" onClick={() => void reset()}>Joriy tariflarni qayta yuklash</Button></div>
    <dl className="tariff-summary" aria-label="Tariflar holati">{[['Jami xonalar', data.summary.physical], ['Mehmon xonalari', data.summary.sellable], ['Narx belgilangan', data.summary.configured], ['Narx belgilanmagan', data.summary.unconfigured], ['Tarif guruhlari', data.summary.groups]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <section className="tariff-revenue"><h2>Barcha xonalar band bo‘lgandagi bir kechalik nazariy tushum</h2><strong>{money(data.summary.theoreticalRevenue)}</strong><p>Faqat mehmon xonalarining saqlangan standart tariflari yig‘indisi. Bu haqiqiy daromad yoki kafolatlangan tushum emas; 9-xona hisobga olinmaydi.</p>{data.summary.unconfigured > 0 && <p className="notice">{data.summary.unconfigured} xonaning tarifi belgilanmagan. Nazariy hisob to‘liq emas.</p>}</section>
    <div className="cleaning-tabs tariff-tabs" aria-label="Tarif ko‘rinishi"><button aria-pressed={tab === 'groups'} onClick={() => setTab('groups')}>Guruh tariflari</button><button aria-pressed={tab === 'rooms'} onClick={() => setTab('rooms')}>Xonalar bo‘yicha narxlar</button></div>
    {dirty && <p className="notice" role="status">Saqlanmagan tarif o‘zgarishlari bor. Faqat tahrirlangan va tasdiqlangan guruhlar saqlanadi.</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {tab === 'groups' ? <><div className="tariff-grid">{data.groups.map(group => {
      const draft = drafts[group.id]; const edited = draft && changedDraft(draft);
      return <section className="tariff-group" key={group.id} aria-label={group.title}><h2>{group.title}</h2><div className="tariff-room-numbers" aria-label="Guruh xonalari">{group.numbers.map(number => <span key={number}>{number}</span>)}</div><p className="helper">{group.numbers.length} xona · {group.configured} narx belgilangan · {group.numbers.length - group.configured} belgilanmagan</p><p className="tariff-current">{group.currentRate === null ? 'Turli narxlar belgilangan' : money(group.currentRate)}<small>Joriy standart tarif</small></p><Field label="Yangi bir kechalik narx (UZS)"><UZSInput disabled={busy} value={draft?.value ?? (group.currentRate === '0' ? '' : group.currentRate ?? '')} onChange={value => setDrafts(current => ({ ...current, [group.id]: { value, rooms: current[group.id]?.rooms ?? data.rooms.filter(room => group.roomIds.includes(room.id)) } }))} /></Field><p className="helper">Taʼsir qiladigan: {edited ? group.numbers.length : 0} xona. Individual narxlar ham oldindan ko‘rsatiladi.</p><Button variant="outline" disabled={busy || !edited} onClick={() => startReview('BULK', [[group.id, draft!]])}>Guruh tarifini saqlash</Button></section>;
    })}</div><div className="tariff-save"><p className="helper">Narxlar kelgusi joylashtirish uchun. Faol va tarixiy yashash hisoblari o‘zgarmaydi.</p><Button disabled={busy || !Object.values(drafts).some(changedDraft)} onClick={() => startReview('BULK', Object.entries(drafts))}>{inspect.isPending ? 'Tekshirilmoqda…' : 'Barcha tariflarni saqlash'}</Button></div></> : <section className="workspace"><div className="table-toolbar"><Field label="Xona raqamini qidirish"><input value={search} onChange={event => setSearch(event.target.value)} /></Field><Field label="Tarif guruhi"><select value={groupFilter} onChange={event => setGroupFilter(event.target.value)}><option value="">Barcha guruhlar</option>{data.groups.map(group => <option key={group.id} value={group.id}>{group.title}</option>)}</select></Field><Field label="Qavat"><select value={floorFilter} onChange={event => setFloorFilter(event.target.value)}><option value="">Barcha qavatlar</option><option value="1">1</option><option value="2">2</option></select></Field><Field label="Narx holati"><select value={priceFilter} onChange={event => setPriceFilter(event.target.value)}><option value="">Barcha narxlar</option><option value="configured">Belgilangan</option><option value="missing">Belgilanmagan</option></select></Field></div>{!rows.length ? <Empty>Xona topilmadi.</Empty> : <><p className="helper tariff-table-hint">Narx, holat va tahrirlash ustunlari uchun jadvalni yon tomonga suring.</p><div className="table-scroll tariff-table-scroll" role="region" aria-label="Xonalar tariflari jadvali" tabIndex={0}><table><thead><tr>{['Xona', 'Qavat', 'Toifa', 'Sig‘im', 'Standart bir kechalik narx', 'Holat', 'Amal'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map(room => <tr key={room.id}><td>{room.number}</td><td>{room.floor}</td><td>{categories[room.category]}</td><td>{room.capacity} kishi</td><td>{money(room.nightlyRate)}{room.nightlyRate === '0' && <small className="helper">Belgilanmagan</small>}</td><td>{occupancy[room.occupancy]} · {cleanliness[room.cleanliness]}</td><td><Button variant="outline" onClick={() => { setError(''); setIndividual({ value: room.nightlyRate === '0' ? '' : room.nightlyRate, rooms: [room] }); }}>Tahrirlash</Button></td></tr>)}</tbody></table></div></>}</section>}
    <Drawer open={Boolean(individual) && !review} onOpenChange={open => { if (!open) closeIndividual(); }} title={`${individual?.rooms[0]?.number ?? ''}-xona tarifi`} description="Faqat tanlangan xonaning kelgusi joylashtirish tarifi o‘zgaradi.">{individual && <div className="form-stack"><p>Joriy tarif: {money(individual.rooms[0]!.nightlyRate)}</p><Field label="Standart bir kechalik narx"><UZSInput disabled={busy} value={individual.value} onChange={value => setIndividual(current => current ? { ...current, value } : null)} /></Field>{error && <p className="field-error" role="alert">{error}</p>}<Button disabled={busy || !changedDraft(individual)} onClick={() => startReview('INDIVIDUAL', [['room', individual]])}>Tarifni ko‘rib chiqish</Button></div>}</Drawer>
    <Drawer open={Boolean(review)} onOpenChange={open => { if (!open && !save.isPending) setReview(null); }} title="Tarif o‘zgarishlarini tasdiqlash" description="Oldingi va yangi narxlarni tekshiring. Tasdiqlashgacha narxlar o‘zgarmaydi.">{review && <div className="form-stack"><p><strong>{previewChanges.length} xona narxi o‘zgaradi</strong> · {review.result.changes.map(change => change.number).join(', ')}-xonalar tekshirildi.</p>{review.input.operation === 'BULK' && <p className="notice">Guruhdagi oldin individual belgilangan narxlar ham quyidagi yangi tarif bilan almashtiriladi. Har bir xonaning oldingi narxini tekshiring.</p>}<div className="table-scroll"><table><thead><tr><th>Xona</th><th>Oldingi narx</th><th>Yangi narx</th></tr></thead><tbody>{review.result.changes.map(change => <tr key={change.roomId}><td>{change.number}</td><td>{money(change.previousRate)}</td><td>{money(change.nightlyRate)}{change.previousRate === change.nightlyRate && <small> · O‘zgarmaydi</small>}</td></tr>)}</tbody></table></div>{error && <p className="field-error" role="alert">{error}</p>}<p className="helper">Mehmonlar, yashashlar, to‘lovlar va xonaning xizmat holati o‘zgarmaydi.</p><div className="row-actions"><Button disabled={save.isPending} variant="outline" onClick={() => setReview(null)}>Tahrirga qaytish</Button><Button disabled={save.isPending || !previewChanges.length} onClick={() => save.mutate(review.input)}>{save.isPending ? 'Saqlanmoqda…' : 'O‘zgarishlarni tasdiqlash va saqlash'}</Button></div></div>}</Drawer>
  </>;
}
