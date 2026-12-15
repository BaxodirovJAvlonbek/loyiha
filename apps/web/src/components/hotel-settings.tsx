'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { Button } from './ui/button';
import { Failure, Field, Loading } from './common';

type Profile = { name: string; legalName: string; address: string; phone: string; email: string; website: string; registration: string; receiptFooter: string; receiptWidthMm: number; bilingual: boolean; logoDataUrl?: string };
type Settings = { profile: Profile | null; defaults: { timezone: string; currency: string; checkout: string; breakfast: string; housekeeping: string } };
function ProfileForm({ profile }: { profile: Profile | null }) {
  const client = useQueryClient();
  const [form, setForm] = useState<Omit<Profile, 'logoDataUrl'>>(profile ? (({ logoDataUrl: _logo, ...rest }) => { void _logo; return rest; })(profile) : { name: '', legalName: '', address: '', phone: '', email: '', website: '', registration: '', receiptFooter: '', receiptWidthMm: 80, bilingual: true });
  const save = useMutation({ mutationFn: () => api('/settings/hotel', 'PATCH', form), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['hotel-settings'] }); toast.success('Mehmonxona rekvizitlari saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  return <form className="form-stack settings-form" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <h2>Mehmonxona rekvizitlari</h2><p className="helper">Hujjat chiqarish uchun nom, manzil va telefon talab qilinadi. Oldin berilgan nusxalar bu o‘zgarishdan keyin ham o‘z holicha qoladi.</p>
    <div className="form-grid">{[['name', 'Mehmonxona nomi', 200], ['legalName', 'Yuridik nomi (ixtiyoriy)', 200], ['address', 'Manzil', 500], ['phone', 'Telefon', 50], ['email', 'Email (ixtiyoriy)', 200], ['website', 'Veb-sayt (ixtiyoriy)', 300], ['registration', 'STIR / ro‘yxat rekvizitlari (ixtiyoriy)', 200]].map(([key, label, max]) => <Field key={key} label={String(label)}><input required={['name', 'address', 'phone'].includes(String(key))} type={key === 'email' ? 'email' : key === 'website' ? 'url' : 'text'} maxLength={Number(max)} value={String(form[key as keyof typeof form])} onChange={event => setForm(current => ({ ...current, [String(key)]: event.target.value }))} /></Field>)}</div>
    <Field label="Chek pastki matni (ixtiyoriy)"><textarea maxLength={1000} rows={3} value={form.receiptFooter} onChange={event => setForm(current => ({ ...current, receiptFooter: event.target.value }))} /></Field>
    <Field label="Chek qog‘ozi kengligi (mm)"><input type="number" min={58} max={100} required value={form.receiptWidthMm} onChange={event => setForm(current => ({ ...current, receiptWidthMm: Number(event.target.value) }))} /></Field>
    <label className="checkbox-row"><input type="checkbox" checked={form.bilingual} onChange={event => setForm(current => ({ ...current, bilingual: event.target.checked }))} /><span>Ketish varaqasida inglizcha qo‘shimcha sarlavhalar</span></label>
    {save.error && <p className="field-error" role="alert">{save.error.message}</p>}<Button type="submit" disabled={save.isPending}>Rekvizitlarni saqlash</Button>
  </form>;
}
function LogoForm({ profile }: { profile: Profile | null }) {
  const client = useQueryClient();
  const [error, setError] = useState('');
  const save = useMutation({ mutationFn: (dataUrl: string | null) => api('/settings/hotel/logo', 'POST', { dataUrl }), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['hotel-settings'] }); toast.success('Logotip yangilandi'); }, onError: (error: Error) => setError(error.message) });
  return <section className="settings-logo"><h2>Logotip</h2>{profile?.logoDataUrl && <img className="hotel-logo" src={profile.logoDataUrl} alt="Saqlangan mehmonxona logotipi" />}<p className="helper">PNG yoki JPEG, 128 KB gacha. Rasm serverda tekshiriladi va qayta saqlanadi. Avval rekvizitlarni saqlang.</p><Field label="Yangi logotipni tanlash"><input type="file" accept="image/png,image/jpeg" disabled={!profile || save.isPending} onChange={event => { const file = event.target.files?.[0]; if (!file) return; setError(''); if (file.size > 131072 || !['image/png', 'image/jpeg'].includes(file.type)) { setError('PNG yoki JPEG rasm tanlang, hajmi 128 KB dan oshmasin'); return; } const reader = new FileReader(); reader.onload = () => { if (typeof reader.result === 'string') save.mutate(reader.result); }; reader.onerror = () => setError('Rasmni o‘qib bo‘lmadi'); reader.readAsDataURL(file); }} /></Field>{profile?.logoDataUrl && <Button variant="outline" disabled={save.isPending} onClick={() => { if (window.confirm('Logotipni olib tashlaysizmi? Oldingi hujjatlar o‘zgarmaydi.')) save.mutate(null); }}>Logotipni olib tashlash</Button>}{error && <p className="field-error" role="alert">{error}</p>}</section>;
}
export function HotelSettings() {
  const query = useQuery({ queryKey: ['hotel-settings'], queryFn: () => api<Settings>('/settings/hotel') });
  return <><div className="page-heading"><div><h1>Sozlamalar</h1><p>Mehmonxona rekvizitlari va hujjat andozalari</p></div></div>{query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : <>
    <section className="operational-settings"><h2>Ish tartibi</h2><dl className="detail-list">{[['Vaqt mintaqasi', query.data.defaults.timezone], ['Valyuta', query.data.defaults.currency], ['Standart ketish', query.data.defaults.checkout], ['Nonushta hisoboti', query.data.defaults.breakfast], ['Tozalash rejasi', query.data.defaults.housekeeping]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="helper">Bu tasdiqlangan vaqtlar. Rejalashtirilgan ketish xonani avtomatik bo‘shatmaydi.</p></section>
    <div className="settings-layout"><ProfileForm profile={query.data.profile} /><LogoForm profile={query.data.profile} /></div>
  </>}</>;
}
