'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { dateTime } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Failure, Field, Loading } from './common';

type LinkStatus = { linked: boolean; enabled: boolean; eligible: boolean; codeExpiresAt: string | null };
export function TelegramCell({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ['telegram', userId], queryFn: () => api<LinkStatus>(`/telegram/link-status?userId=${userId}`), refetchInterval: 10000 });
  return <><span>{query.isPending ? 'Tekshirilmoqda…' : query.error ? 'Holatni tekshiring' : !query.data.enabled ? 'Ruxsat o‘chirilgan' : query.data.linked ? 'Ulangan' : 'Ulanmagan'}</span><Button variant="ghost" aria-label={`${name} Telegram ulanishi`} onClick={() => setOpen(true)}>Telegram boshqaruvi</Button>{open && <TelegramDialog userId={userId} name={name} onClose={() => setOpen(false)} />}</>;
}
function TelegramDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const client = useQueryClient();
  const [secret, setSecret] = useState<{ code: string; expiresAt: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const query = useQuery({ queryKey: ['telegram', userId], queryFn: () => api<LinkStatus>(`/telegram/link-status?userId=${userId}`), refetchInterval: 10000 });
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const generated = useMutation({ gcTime: 0, mutationFn: () => api<{ code: string; expiresAt: string }>('/telegram/link-code', 'POST', { userId }), onSuccess: async data => { setSecret(data); await client.invalidateQueries({ queryKey: ['telegram', userId] }); }, onError: (error: Error) => toast.error(error.message) });
  const revoke = useMutation({ mutationFn: (enabled?: boolean) => api('/telegram/revoke', 'POST', { userId, confirm: true, ...(enabled === undefined ? {} : { enabled }) }), onSuccess: async () => { setSecret(null); await client.invalidateQueries({ queryKey: ['telegram', userId] }); toast.success('Telegram ruxsati yangilandi'); }, onError: (error: Error) => toast.error(error.message) });
  const expired = secret && Date.parse(secret.expiresAt) <= now;
  const status = query.data;
  return <Drawer open onOpenChange={open => { if (!open) onClose(); }} title="Telegram ulanishi" description={`${name} · faqat tozalovchi va oshpaz hisoblari uchun`}><div className="form-stack">
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : status && <>
      <dl className="detail-list"><div><dt>Ulanish</dt><dd>{status.linked ? 'Ulangan' : 'Ulanmagan'}</dd></div><div><dt>Telegram ruxsati</dt><dd>{status.enabled ? 'Yoqilgan' : 'O‘chirilgan'}</dd></div></dl>
      {!status.eligible && <p className="notice">Ulash uchun hisob faol bo‘lishi va tozalovchi yoki oshpaz vazifasida bo‘lishi kerak.</p>}
      {status.linked ? <Button variant="outline" disabled={revoke.isPending} onClick={() => { if (window.confirm('Telegram ulanishini bekor qilasizmi? Xodim botdan foydalanish uchun yangi kod olishi kerak bo‘ladi.')) revoke.mutate(undefined); }}>Ulanishni bekor qilish</Button> : <>
        <p className="helper">Kod bir marta ishlatiladi va 10 daqiqa amal qiladi. Xodim uni botning shaxsiy chatiga yuboradi. Yangi kod oldingisini bekor qiladi.</p>
        <Button disabled={!status.eligible || !status.enabled || generated.isPending} onClick={() => generated.mutate()}>{generated.isPending ? 'Yaratilmoqda…' : 'Yangi ulanish kodi yaratish'}</Button>
        {secret && !expired && status.codeExpiresAt === secret.expiresAt && <section className="telegram-code"><Field label="Bir martalik ulanish kodi"><input readOnly value={secret.code} spellCheck={false} autoComplete="off" onFocus={event => event.target.select()} /></Field><p className="helper">Amal qiladi: {dateTime(secret.expiresAt)}. Kod faqat shu oynada ko‘rsatiladi.</p><Button variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(secret.code); toast.success('Kod nusxalandi'); } catch { toast.error('Kod maydonini tanlab, qo‘lda nusxalang'); } }}>Kodni nusxalash</Button></section>}
        {expired && <p className="notice" role="status">Kod muddati tugadi. Yangi kod yarating.</p>}
        {!secret && status.codeExpiresAt && <p className="helper">{Date.parse(status.codeExpiresAt) > now ? `Oldingi kod ${dateTime(status.codeExpiresAt)} gacha amal qiladi; qayta ko‘rsatilmaydi.` : 'Oldingi kod muddati tugagan. Yangi kod yarating.'}</p>}
      </>}
      <Button variant="outline" disabled={revoke.isPending} onClick={() => { if (window.confirm(status.enabled ? 'Telegram ruxsatini o‘chirasizmi? Ulanish va ishlatilmagan kodlar bekor qilinadi.' : 'Telegram ruxsatini yoqasizmi? Ulash uchun yangi kod kerak bo‘ladi.')) revoke.mutate(!status.enabled); }}>{status.enabled ? 'Telegram ruxsatini o‘chirish' : 'Telegram ruxsatini yoqish'}</Button>
    </>}
    {generated.error && <p className="field-error" role="alert">{generated.error.message}</p>}{revoke.error && <p className="field-error" role="alert">{revoke.error.message}</p>}
  </div></Drawer>;
}
