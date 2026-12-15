'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Field } from './common';
import { money } from '../lib/types';

export const validNightlyRate = (value: string) => /^\d{1,16}$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 1000000000000000n;
export function useCheckInPricing(defaultRate: string) {
  const [rate, update] = useState(defaultRate === '0' ? '' : defaultRate);
  const edited = useRef(false);
  useEffect(() => { if (!edited.current) update(defaultRate === '0' ? '' : defaultRate); }, [defaultRate]);
  const [error, setError] = useState('');
  const [arrival] = useState(() => new Date());
  return { rate, arrival, error, setRate: (value: string) => { edited.current = true; update(value); setError(''); }, validate: () => {
    if (validNightlyRate(rate)) return true;
    setError('Musbat bir kechalik narxni butun so‘mda kiriting. Bepul joylashtirish bu shaklda qo‘llab-quvvatlanmaydi.'); return false;
  } };
}
export function hotelArrival(value: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(value);
  const part = (type: string) => parts.find(item => item.type === type)!.value;
  return `${part('day')}.${part('month')}.${part('year')}, ${part('hour')}:${part('minute')}`;
}
export function UZSInput({ value, onChange, ...props }: { value: string; onChange: (value: string) => void; disabled?: boolean; required?: boolean }) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (cursor.current !== null && inputRef.current === document.activeElement) inputRef.current?.setSelectionRange(cursor.current, cursor.current);
    cursor.current = null;
  }, [value, editing]);
  const formatted = /^\d+$/.test(value) ? value.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : value;
  // Focus never rewrites selected text. Switch to raw digits on the first edit,
  // preserving the caret when grouping spaces are removed; regroup on blur.
  return <input {...props} ref={inputRef} inputMode="numeric" autoComplete="off" maxLength={24} value={editing ? value : formatted} onBlur={() => setEditing(false)} onChange={event => {
    cursor.current = event.target.value.slice(0, event.target.selectionStart ?? 0).replace(/\s/g, '').length;
    setEditing(true); onChange(event.target.value.replace(/[\s\u00a0\u202f]/g, ''));
  }} />;
}
export function CheckInPricing({ defaultRate, rate, onChange, error, departureDate, arrival }: { defaultRate: string; rate: string; onChange: (value: string) => void; error: string; departureDate: string; arrival: Date }) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(arrival);
  const end = Date.parse(`${departureDate}T12:00:00+05:00`);
  const nights = departureDate && end > arrival.getTime() ? Math.max(1, Math.round((Date.parse(departureDate) - Date.parse(day)) / 86400000)) : 0;
  const total = nights && validNightlyRate(rate) ? BigInt(rate) * BigInt(nights) : null;
  return <section className="form-stack" aria-label="Yashash narxi"><h3>Yashash narxi</h3>
    <Field label="Standart bir kechalik narx"><input readOnly value={money(defaultRate)} /></Field>
    {defaultRate === '0' && <p className="notice">Xonaning standart narxi sozlanmagan. Shu yashash uchun kelishilgan musbat narxni kiriting; administrator standart tarifni alohida sozlaydi.</p>}
    <Field label="Bir kechalik narx" error={error}><UZSInput value={rate} onChange={onChange} required /></Field>
    <p className="helper">Kelishilgan narx faqat shu yashashga tegishli. Xonaning standart tarifi o‘zgarmaydi.</p>
    <dl className="detail-list"><div><dt>Yashash muddati</dt><dd>{nights ? `${nights} tun` : 'Ketish sanasini tanlang'}</dd></div><div><dt>Jami summa</dt><dd>{total === null ? 'Narx va ketish sanasini kiriting' : money(total.toString())}</dd></div><div><dt>Hozir to‘langan summa</dt><dd>{money('0')}</dd></div><div><dt>Qolgan qarzdorlik</dt><dd>{total === null ? '—' : money(total.toString())}</dd></div></dl>
    <p className="helper">Bu taxminiy hisob. Server haqiqiy kelish vaqti, 12:00 ketish vaqti va kelishilgan narx bilan qayta hisoblaydi. Joylashtirilgach, haqiqiy to‘lovni shu oynada alohida tasdiqlash mumkin; to‘lov avtomatik yaratilmaydi.</p>
  </section>;
}
