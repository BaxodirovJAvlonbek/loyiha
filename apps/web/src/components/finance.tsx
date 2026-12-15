'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, ApiError } from '../lib/api';
import { dateTime, methodNames, money, paymentNames, transactionNames, type Billing, type StayAccount } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';

export const refreshHotel = (client: QueryClient) => Promise.all(['room-tariffs', 'dashboard', 'rooms', 'guests', 'stays', 'payments', 'stay-finance', 'cleaning-tasks', 'housekeeping', 'checkout-reports', 'automation'].map(key => client.invalidateQueries({ queryKey: [key] })));
export function PaymentBadge({ status }: { status: Billing['paymentStatus'] }) { return <span className={`status payment-${status}`}>{paymentNames[status]}</span>; }
export function Pager({ page, pageSize = 20, total, onChange }: { page: number; pageSize?: number; total: number; onChange: (page: number) => void }) {
  return <div className="pagination"><span>{total} ta yozuv</span><div><Button variant="outline" disabled={page <= 1} onClick={() => onChange(page - 1)}>Oldingi</Button><span>{page} / {Math.max(1, Math.ceil(total / pageSize))}</span><Button variant="outline" disabled={page * pageSize >= total} onClick={() => onChange(page + 1)}>Keyingi</Button></div></div>;
}

const formSchema = z.object({ amount: z.string().regex(/^[0-9]{1,19}$/, 'Summani butun so‘mda kiriting').refine(value => {
  try { const amount = BigInt(value); return amount > 0n && amount <= 9223372036854775807n; } catch { return false; }
}, 'Musbat, ruxsat etilgan summani kiriting'), method: z.enum(['CASH', 'CARD']) });
type PaymentValues = z.infer<typeof formSchema>;
type Attempt = PaymentValues & { stayId: string; idempotencyKey: string };

function PaymentForm({ account, checkIn = false }: { account: StayAccount; checkIn?: boolean }) {
  const client = useQueryClient();
  const attemptKey = ['payment-attempt', account.stay.id];
  // Keep an uncertain network attempt across drawer closes; logout clears this cache.
  const [attempt, setAttempt] = useState<Attempt | null>(() => client.getQueryData<Attempt>(attemptKey) ?? null);
  const [formError, setFormError] = useState('');
  const [received, setReceived] = useState(false);
  const { register, handleSubmit, setValue, reset, formState: { errors } } = useForm<PaymentValues>({ resolver: zodResolver(formSchema), defaultValues: { amount: attempt?.amount ?? '', method: attempt?.method ?? 'CASH' } });
  const save = useMutation({ mutationFn: (body: Attempt) => api('/payments', 'POST', body),
    onSuccess: async () => {
      client.removeQueries({ queryKey: attemptKey }); setAttempt(null); setFormError(''); reset({ amount: '', method: 'CASH' }); setReceived(false);
      await refreshHotel(client); toast.success('To‘lov qayd etildi');
    }, onError: async (error: Error) => {
      if (error instanceof ApiError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status)) {
        client.removeQueries({ queryKey: attemptKey }); setAttempt(null); await refreshHotel(client);
      }
      setFormError(error.message); toast.error(error.message);
    },
  });
  const submit = (values: PaymentValues) => {
    if (checkIn && !attempt && !received) { setFormError('Haqiqiy to‘lov qabul qilinganini tasdiqlang'); return; }
    if (!attempt && BigInt(values.amount) > BigInt(account.billing.remainingBalance)) { setFormError('Summa qolgan qarzdorlikdan oshmasin'); return; }
    const body = client.getQueryData<Attempt>(attemptKey) ?? attempt ?? { ...values, stayId: account.stay.id, idempotencyKey: crypto.randomUUID() };
    client.setQueryDefaults(attemptKey, { gcTime: Infinity });
    client.setQueryData(attemptKey, body); setAttempt(body); setFormError(''); save.mutate(body);
  };
  if (account.stay.status === 'CANCELLED') return <p className="notice">Bekor qilingan yashash uchun to‘lov qabul qilinmaydi.</p>;
  if (account.billing.remainingBalance === '0' && !attempt) return <p className="success-note">Qarzdorlik yo‘q. To‘lovlar tarixi quyida saqlanadi.</p>;
  return <form className="form-stack" noValidate onSubmit={handleSubmit(submit)}>
    <h3>To‘lovni qayd etish</h3>
    {attempt && !save.isPending && <p className="notice" role="status">Oldingi so‘rov javobi aniq emas. Yangi to‘lov yaratishdan oldin shu so‘rovni qayta tekshiring.</p>}
    <Field label={checkIn ? 'Hozir to‘langan summa' : 'To‘lov summasi (so‘m)'} error={errors.amount?.message}><input {...register('amount')} inputMode="numeric" maxLength={19} disabled={save.isPending || Boolean(attempt)} /></Field>
    <Field label={checkIn ? 'To‘lov turi' : 'To‘lov usuli'}><select {...register('method')} disabled={save.isPending || Boolean(attempt)}><option value="CASH">Naqd pul</option><option value="CARD">Plastik karta</option></select></Field>
    {checkIn && <label className="checkbox-row"><input type="checkbox" checked={received} disabled={save.isPending || Boolean(attempt)} onChange={event => setReceived(event.target.checked)} /><span>Ushbu mablag‘ haqiqatan qabul qilinganini tasdiqlayman</span></label>}
    {formError && <p className="field-error" role="alert">{formError}</p>}
    <div className="row-actions"><Button variant="outline" type="button" disabled={save.isPending || Boolean(attempt)} onClick={() => setValue('amount', account.billing.remainingBalance, { shouldValidate: true })}>Qoldiq summasini kiritish</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Qayd etilmoqda…' : attempt ? 'To‘lovni qayta tekshirish' : 'To‘lovni saqlash'}</Button></div>
  </form>;
}

function CheckoutForm({ account, onDone, onRefresh, reportId }: { account: StayAccount; onDone: () => void; onRefresh: () => void; reportId?: string }) {
  const client = useQueryClient();
  const snapshot = `${account.billing.totalAmount}:${account.billing.paidAmount}`;
  const [approved, setApproved] = useState<string | null>(null);
  const [unpaidApproval, setUnpaidApproval] = useState<string | null>(null);
  const unpaid = BigInt(account.billing.remainingBalance) > 0n;
  const checkout = useMutation({ mutationFn: () => api(reportId ? `/checkout-reports/${reportId}/confirm` : `/stays/${account.stay.id}/check-out`, 'POST', {
    confirm: true, acknowledgeUnpaid: unpaid && unpaidApproval === snapshot,
    expectedTotalAmount: account.billing.totalAmount, expectedPaidAmount: account.billing.paidAmount,
  }), onSuccess: async () => { await refreshHotel(client); toast.success('Ketish tasdiqlandi. Xona to‘liq tozalashni kutmoqda'); onDone(); },
  onError: (error: Error) => { setApproved(null); setUnpaidApproval(null); toast.error(error.message); onRefresh(); } });
  if (account.stay.status !== 'ACTIVE') return <p className="notice">Bu yashash faol emas. {account.stay.actualCheckOut ? `Haqiqiy ketish: ${dateTime(account.stay.actualCheckOut)}.` : ''}</p>;
  return <div className="form-stack">
    <h3>Haqiqiy ketishni tasdiqlash</h3>
    <p className="helper">Tasdiqlanganda yashash yakunlanadi, xona bo‘shaydi va iflos deb belgilanadi. Bitta to‘liq tozalash vazifasi yaratiladi.</p>
    {unpaid && <p className="unpaid-warning" role="alert">Diqqat: {money(account.billing.remainingBalance)} qarzdorlik mavjud. Ketish bu qarzni o‘chirmaydi va to‘langan deb belgilamaydi.</p>}
    <label className="checkbox-row"><input type="checkbox" checked={approved === snapshot} disabled={checkout.isPending} onChange={event => setApproved(event.target.checked ? snapshot : null)} /><span>Mehmon haqiqatan ketganini tasdiqlayman</span></label>
    {unpaid && <label className="checkbox-row"><input type="checkbox" checked={unpaidApproval === snapshot} disabled={checkout.isPending} onChange={event => setUnpaidApproval(event.target.checked ? snapshot : null)} /><span>To‘lanmagan qoldiq saqlanishini tushunaman</span></label>}
    {checkout.error && <p className="field-error" role="alert">{checkout.error.message}</p>}
    <Button disabled={checkout.isPending || approved !== snapshot || (unpaid && unpaidApproval !== snapshot)} onClick={() => checkout.mutate()}>{checkout.isPending ? 'Tasdiqlanmoqda…' : 'Ketishni tasdiqlash'}</Button>
  </div>;
}

export function StayAccountContent({ stayId, intent, onDone, reportId, checkIn = false }: { checkIn?: boolean; stayId: string; intent: 'payment' | 'checkout'; onDone: () => void; reportId?: string }) {
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['stay-finance', stayId, page], queryFn: () => api<StayAccount>(`/stays/${stayId}/payments?page=${page}&pageSize=10`), refetchInterval: 10000 });
  if (query.isPending) return <Loading />;
  if (query.error) return <Failure error={query.error} retry={() => void query.refetch()} />;
  const account = query.data;
  return <div className="form-stack">
    <h3>{account.stay.room.number}-xona</h3>
    <div className="account-guests">{account.stay.guests.map(({ guest, isPrimary }) => <p key={guest.id}>{guest.lastName} {guest.firstName} {guest.middleName ?? ''} · {guest.nationality}{isPrimary ? ' · asosiy mehmon' : ''}</p>)}</div>
    <dl className="detail-list"><div><dt>Kelish</dt><dd>{dateTime(account.stay.actualCheckIn)}</dd></div><div><dt>Rejadagi ketish</dt><dd>{dateTime(account.stay.plannedCheckOut)}</dd></div><div><dt>Haqiqiy ketish</dt><dd>{account.stay.actualCheckOut ? dateTime(account.stay.actualCheckOut) : 'Hali tasdiqlanmagan'}</dd></div><div><dt>Jami summa</dt><dd>{money(account.billing.totalAmount)}</dd></div><div><dt>To‘langan summa</dt><dd>{money(account.billing.paidAmount)}</dd></div><div><dt>Qolgan qarzdorlik</dt><dd>{money(account.billing.remainingBalance)}</dd></div>{account.billing.creditAmount !== '0' && <div><dt>Ortiqcha to‘langan</dt><dd>{money(account.billing.creditAmount)}</dd></div>}</dl>
    {checkIn && <dl className="detail-list"><div><dt>Bir kechalik narx</dt><dd>{money(account.stay.nightlyRate)}</dd></div><div><dt>Yashash muddati</dt><dd>{BigInt(account.stay.nightlyRate) > 0n ? (BigInt(account.stay.totalAmount) / BigInt(account.stay.nightlyRate)).toString() : '—'} tun</dd></div></dl>}<PaymentBadge status={account.billing.paymentStatus} />
    {intent === 'checkout' ? <CheckoutForm account={account} reportId={reportId} onDone={onDone} onRefresh={() => { void query.refetch(); void client.invalidateQueries({ queryKey: ['checkout-reports'] }); void client.invalidateQueries({ queryKey: ['automation'] }); }} /> : <PaymentForm account={account} checkIn={checkIn} />}
    <section><h3>To‘lovlar tarixi</h3>{!account.items.length ? <Empty>Hali to‘lov qayd etilmagan.</Empty> : <ol className="payment-history">{account.items.map(payment => <li key={payment.id}><strong>{money(payment.amount)} · {methodNames[payment.method]}</strong><span>{dateTime(payment.transactionAt)}</span><small>{transactionNames[payment.status]}</small></li>)}</ol>}<Pager page={page} pageSize={10} total={account.total} onChange={setPage} /></section>
  </div>;
}

export type FinanceSelection = { stayId: string; intent: 'payment' | 'checkout' };
export function StayFinanceDialog({ selection, onClose }: { selection: FinanceSelection | null; onClose: () => void }) {
  return <Drawer open={Boolean(selection)} onOpenChange={open => { if (!open) onClose(); }} title={selection?.intent === 'checkout' ? 'Ketishni tasdiqlash' : 'Yashash hisobi va to‘lov'} description="Hisobdagi summalar butun so‘mda. Vaqt — Asia/Tashkent.">
    {selection && <StayAccountContent key={`${selection.stayId}:${selection.intent}`} stayId={selection.stayId} intent={selection.intent} onDone={onClose} />}
  </Drawer>;
}
