'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, apiFile, ApiError } from '../lib/api';
import { dateTime, money, methodNames, type Page, type Stay, type StayAccount } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { Pager } from './finance';

type DocumentType = 'DEPARTURE' | 'PAYMENT_RECEIPT' | 'PAYMENT_SUMMARY';
export const documentNames = { DEPARTURE: 'Ketish varaqasi', PAYMENT_RECEIPT: 'To‘lov cheki', PAYMENT_SUMMARY: 'To‘lovlar hisoboti' };
type IssuedDocument = { id: string; number: string; stayId: string; type: DocumentType; issuedAt: string; status: 'ISSUED' | 'SUPERSEDED' | 'LEGACY'; format: string; templateVersion: string; checksum: string; guest?: string; room?: number; paymentId?: string | null;
  snapshot?: { guest: string; room: number; hotel: { name: string }; payment?: { amount: string; method: string } | null }; replacedBy?: { number: string } | null };
const statusNames = { ISSUED: 'Berilgan', SUPERSEDED: 'Almashtirilgan', LEGACY: 'Eski yozuv · PDF yo‘q' };

function PdfPreview({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<Error | null>(null);
  const [retry, setRetry] = useState(0);
  const query = useQuery({ queryKey: ['documents', 'detail', id], queryFn: () => api<IssuedDocument>(`/documents/${id}`), enabled: Boolean(id) });
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController(); let objectUrl = '';
    apiFile(`/documents/${id}/pdf`, controller.signal).then(blob => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); } }).catch((error: Error) => { if (!controller.signal.aborted) setError(error); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [id, retry]);
  const print = () => {
    const popup = window.open(`/api/documents/${id}/print`, '_blank');
    if (!popup) { toast.error('Chop etish uchun yangi oynaga ruxsat bering yoki PDFni yuklab oling'); return; }
    popup.opener = null;
    popup.addEventListener('load', () => { void popup.document.fonts.ready.then(() => { popup.focus(); popup.print(); }).catch(() => toast.error('Chop etish oynasini tekshiring')); }, { once: true });
  };
  return <Drawer open={Boolean(id)} onOpenChange={open => { if (!open) onClose(); }} title={query.data?.number ?? 'Hujjat ko‘rinishi'} description="Saqlangan asl nusxa. Qayta chop etish hujjat mazmunini o‘zgartirmaydi.">
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : query.data && <div className="form-stack">
      <h3>{documentNames[query.data.type]}</h3><p>{statusNames[query.data.status]} · Andoza {query.data.templateVersion} · {dateTime(query.data.issuedAt)}</p>
      {query.data.replacedBy && <p className="notice">Yangi nusxa: {query.data.replacedBy.number}. Bu eski nusxa tarix uchun saqlangan.</p>}
      {query.data.snapshot?.payment && <p>Ushbu tranzaksiya: {money(query.data.snapshot.payment.amount)} · {methodNames[query.data.snapshot.payment.method as 'CASH' | 'CARD']}</p>}
      <div className="row-actions">{url && <a className="button button-primary" href={url} download={`${query.data.number}.pdf`}>PDF yuklab olish</a>}<Button variant="outline" disabled={!url} onClick={print}>Chop etish</Button></div>
      <p className="helper">Brauzer chop etish oynasi ochiladi. Jismoniy printer tanlash va nusxalar soni shu oynada belgilanadi.</p>
      {error ? <Failure error={error} retry={() => { setError(null); setRetry(value => value + 1); }} /> : url ? <iframe title="Hujjat PDF ko‘rinishi" className="pdf-preview" src={url} /> : <Loading />}
    </div>}
  </Drawer>;
}
function IssueForm({ stayId, initialType = 'PAYMENT_SUMMARY', onIssued, replaces }: { stayId: string; initialType?: DocumentType; onIssued: (id: string) => void; replaces?: IssuedDocument }) {
  const client = useQueryClient();
  const [type, setType] = useState<DocumentType>(initialType);
  const [format, setFormat] = useState(replaces?.format ?? 'A4');
  const [paymentId, setPayment] = useState(replaces?.paymentId ?? '');
  const [guestId, setGuest] = useState('');
  const [reason, setReason] = useState('');
  const [page, setPage] = useState(1);
  const [locked, setLocked] = useState(false);
  const request = useRef<Record<string, unknown> | null>(null);
  const account = useQuery({ queryKey: ['documents', 'source', stayId, page], queryFn: () => api<StayAccount>(`/stays/${stayId}/payments?page=${page}&pageSize=20`) });
  const save = useMutation({ mutationFn: () => {
    request.current ??= { stayId, type, format: type === 'DEPARTURE' ? 'A4' : format, requestKey: crypto.randomUUID(), ...(type === 'PAYMENT_RECEIPT' ? { paymentId } : {}), ...(guestId ? { guestId } : {}), ...(replaces ? { replacesId: replaces.id, reason } : {}) };
    setLocked(true); return api<IssuedDocument>('/documents', 'POST', request.current);
  }, onSuccess: async result => { await client.invalidateQueries({ queryKey: ['documents'] }); await client.invalidateQueries({ queryKey: ['audit'] }); toast.success('Hujjat saqlandi'); onIssued(result.id); },
    onError: (error: Error) => { if (error instanceof ApiError && [400, 403, 404, 409].includes(error.status)) { request.current = null; setLocked(false); } } });
  if (account.isPending) return <Loading />;
  if (account.error) return <Failure error={account.error} retry={() => void account.refetch()} />;
  const source = account.data;
  return <form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <h3>{source.stay.room.number}-xona · {source.stay.guests.find(person => person.isPrimary)?.guest.lastName}</h3>
    <Field label="Hujjat turi"><select disabled={locked || Boolean(replaces)} value={type} onChange={event => { setType(event.target.value as DocumentType); setFormat('A4'); }}>{Object.entries(documentNames).map(([key, label]) => <option key={key} value={key} disabled={key === 'DEPARTURE' && source.stay.status !== 'CHECKED_OUT'}>{label}</option>)}</select></Field>
    {type === 'DEPARTURE' ? <p className="notice">Faqat tasdiqlangan haqiqiy ketish sanasi ko‘rsatiladi. Immigratsiya yoki davlat tasdig‘i emas.</p> : <p className="notice">{type === 'PAYMENT_RECEIPT' ? 'Chek tanlangan bitta yakunlangan to‘lovni tasdiqlaydi. Rasmiy fiskal chek emas.' : 'Bu alohida to‘lov cheki emas, yashash bo‘yicha to‘lovlar hisoboti.'}</p>}
    <Field label="Hujjatdagi mehmon"><select disabled={locked} value={guestId} onChange={event => setGuest(event.target.value)}><option value="">Asosiy mehmon</option>{source.stay.guests.map(person => <option key={person.guest.id} value={person.guest.id}>{person.guest.lastName} {person.guest.firstName}</option>)}</select></Field>
    {type === 'PAYMENT_RECEIPT' && <><Field label="To‘lov tranzaksiyasi"><select required disabled={locked || Boolean(replaces)} value={paymentId} onChange={event => setPayment(event.target.value)}><option value="">To‘lovni tanlang</option>{replaces?.paymentId && !source.items.some(payment => payment.id === replaces.paymentId) && <option value={replaces.paymentId}>Asl hujjat tranzaksiyasi · {replaces.paymentId}</option>}{source.items.filter(payment => payment.status === 'COMPLETED').map(payment => <option key={payment.id} value={payment.id}>{dateTime(payment.transactionAt)} · {money(payment.amount)} · {methodNames[payment.method]}</option>)}</select></Field>{!replaces && source.total > 20 && <Pager page={page} total={source.total} onChange={value => { if (!locked && !replaces) { setPage(value); setPayment(''); } }} />}</>}
    {type !== 'DEPARTURE' && <Field label="Chop etish formati"><select disabled={locked} value={format} onChange={event => setFormat(event.target.value)}><option value="A4">A4</option><option value="NARROW">Chek qog‘ozi · sozlangan kenglik</option></select></Field>}
    {replaces && <Field label="Qayta chiqarish sababi"><textarea required disabled={locked} minLength={5} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></Field>}
    {save.error && <div role="alert" className="field-error"><p>{save.error.message}</p>{locked && <p>Javob holati nomaʼlum. Shu so‘rovni qayta tekshirish yangi hujjat yaratmaydi.</p>}</div>}
    <Button type="submit" disabled={save.isPending || (type === 'PAYMENT_RECEIPT' && !paymentId)}>{save.isPending ? 'PDF tayyorlanmoqda…' : locked ? 'Hujjatni qayta tekshirish' : replaces ? 'Yangi nusxa chiqarish' : 'Hujjat chiqarish'}</Button>
  </form>;
}
export function StayDocuments({ stayId, status }: { stayId: string; status: string }) {
  const [type, setType] = useState<DocumentType | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  return <><div className="row-actions">{status === 'CHECKED_OUT' && <Button variant="outline" onClick={() => setType('DEPARTURE')}>Ketish varaqasini chiqarish</Button>}<Button variant="outline" onClick={() => setType('PAYMENT_RECEIPT')}>To‘lov cheki</Button><Button variant="ghost" onClick={() => setType('PAYMENT_SUMMARY')}>To‘lovlar hisoboti</Button></div><Drawer open={Boolean(type)} onOpenChange={open => { if (!open) setType(null); }} title="Hujjat chiqarish" description="Qiymatlar va mehmonxona rekvizitlari berilgan nusxada saqlanadi.">{type && <IssueForm key={type} stayId={stayId} initialType={type} onIssued={id => { setType(null); setPreview(id); }} />}</Drawer><PdfPreview key={preview} id={preview} onClose={() => setPreview(null)} /></>;
}
export function Documents() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [stayId, setStay] = useState('');
  const [search, setSearch] = useState('');
  const [replacement, setReplacement] = useState<IssuedDocument | undefined>();
  const params = new URLSearchParams({ page: String(page), direction: 'desc', ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) });
  const query = useQuery({ queryKey: ['documents', params.toString()], queryFn: () => api<Page<IssuedDocument>>(`/documents?${params}`) });
  const stays = useQuery({ queryKey: ['documents', 'stays', search], queryFn: () => api<Page<Stay>>(`/stays?search=${encodeURIComponent(search)}`), enabled: issuing && !stayId });
  const filter = (key: string, value: string) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  return <><div className="page-heading"><div><h1>Hujjatlar</h1><p>Berilgan PDFlar va saqlangan nusxalar tarixi</p></div><Button onClick={() => { setStay(''); setReplacement(undefined); setIssuing(true); }}>Hujjat chiqarish</Button></div>
    <section className="workspace"><div className="document-filters"><Field label="Mehmon bo‘yicha qidirish"><input value={filters.search ?? ''} maxLength={100} onChange={event => filter('search', event.target.value)} /></Field><Field label="Hujjat raqami"><input value={filters.number ?? ''} maxLength={100} onChange={event => filter('number', event.target.value)} /></Field><Field label="Xona"><select value={filters.room ?? ''} onChange={event => filter('room', event.target.value)}><option value="">Barcha xonalar</option>{Array.from({ length: 22 }, (_, index) => index + 1).filter(number => number !== 9).map(number => <option key={number} value={number}>{number}-xona</option>)}</select></Field><Field label="Hujjat turi"><select value={filters.type ?? ''} onChange={event => filter('type', event.target.value)}><option value="">Barcha turlar</option>{Object.entries(documentNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field><Field label="Berilgan sana · dan"><input type="date" value={filters.from ?? ''} onChange={event => filter('from', event.target.value)} /></Field><Field label="Berilgan sana · gacha"><input type="date" value={filters.to ?? ''} onChange={event => filter('to', event.target.value)} /></Field></div>
      {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <Empty>Bu filtrlar bo‘yicha hujjat topilmadi.</Empty> : <div className="table-scroll"><table><thead><tr><th>Raqam / turi</th><th>Mehmon / xona</th><th>Berilgan</th><th>Holat / andoza</th><th>Amallar</th></tr></thead><tbody>{query.data.items.map(doc => <tr key={doc.id}><td><strong>{doc.number}</strong><small>{documentNames[doc.type]}</small></td><td>{doc.guest}<small>{doc.room ? `${doc.room}-xona` : 'Eski yozuv'}</small></td><td>{dateTime(doc.issuedAt)}</td><td>{statusNames[doc.status]}<small>{doc.templateVersion} · {doc.format === 'A4' ? 'A4' : 'Chek qog‘ozi'}</small></td><td><div className="row-actions"><Button variant="outline" disabled={doc.status === 'LEGACY'} onClick={() => setPreview(doc.id)}>PDF ko‘rish</Button>{doc.status !== 'SUPERSEDED' && <Button variant="ghost" onClick={() => { setReplacement(doc); setStay(doc.stayId); setIssuing(true); }}>Qayta chiqarish</Button>}</div></td></tr>)}</tbody></table></div>}
      {query.data && <Pager page={page} total={query.data.total} onChange={setPage} />}</section>
    <Drawer open={issuing} onOpenChange={setIssuing} title={replacement ? 'Hujjatni almashtirish' : 'Hujjat chiqarish'} description="Eski nusxalar o‘zgarmaydi. Qayta chop etish uchun saqlangan PDFni oching.">
      {stayId ? <IssueForm key={`${stayId}:${replacement?.id ?? ''}`} stayId={stayId} initialType={replacement?.type} replaces={replacement} onIssued={id => { setIssuing(false); setPreview(id); }} /> : <div className="form-stack"><Field label="Yashashni mehmon yoki xona bo‘yicha qidirish"><input value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /></Field>{stays.isPending ? <Loading /> : stays.error ? <Failure error={stays.error} retry={() => void stays.refetch()} /> : !stays.data.items.length ? <Empty>Yashash topilmadi.</Empty> : stays.data.items.map(stay => <Button key={stay.id} variant="outline" onClick={() => setStay(stay.id)}>{stay.room.number}-xona · {stay.guests.find(person => person.isPrimary)?.guest.lastName} · {stay.status === 'ACTIVE' ? 'Faol' : 'Yakunlangan'}</Button>)}</div>}
    </Drawer><PdfPreview key={preview} id={preview} onClose={() => setPreview(null)} />
  </>;
}
