'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { api } from '../lib/api';
import { roleNames, type Page, type Role } from '../lib/types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Failure, Field, Loading } from './common';
import { TelegramCell } from './telegram-management';
type Staff = { id: string; username: string; role: Role; active: boolean; employeeProfile?: { displayName: string; phone?: string } };
export function Staff() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Staff>();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('RECEPTIONIST');
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['users', page], queryFn: () => api<Page<Staff>>(`/users?page=${page}`) });
  const save = useMutation({ mutationFn: (body: unknown) => api(`/users${selected ? `/${selected.id}` : ''}`, selected ? 'PATCH' : 'POST', body),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['users'] }); setOpen(false); setPassword(''); toast.success('Xodim maʼlumotlari saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  const toggle = useMutation({ mutationFn: (staff: Staff) => api(`/users/${staff.id}`, 'PATCH', { active: !staff.active }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['users'] }); toast.success('Hisob holati yangilandi'); }, onError: (error: Error) => toast.error(error.message) });
  return <><div className="page-heading"><div><h1>Xodimlar</h1><p>Hisoblar va xizmat ruxsatlari</p></div><Button onClick={() => { setSelected(undefined); setUsername(''); setDisplayName(''); setPhone(''); setPassword(''); setRole('RECEPTIONIST'); setOpen(true); }}><Plus size={18} /> Xodim qo‘shish</Button></div>
    <section className="workspace">{query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : <div className="table-scroll"><table><thead><tr><th>Xodim</th><th>Login</th><th>Vazifa</th><th>Holat</th><th>Telegram</th><th>Amallar</th></tr></thead><tbody>{query.data.items.map(staff => <tr key={staff.id}><td>{staff.employeeProfile?.displayName ?? staff.username}</td><td>{staff.username}</td><td>{roleNames[staff.role]}</td><td>{staff.active ? 'Faol' : 'O‘chirilgan'}</td><td>{['HOUSEKEEPER', 'CHEF'].includes(staff.role) ? <TelegramCell userId={staff.id} name={staff.employeeProfile?.displayName ?? staff.username} /> : 'Bu vazifa uchun yo‘q'}</td><td><div className="row-actions"><Button variant="outline" onClick={() => { setSelected(staff); setUsername(staff.username); setDisplayName(staff.employeeProfile?.displayName ?? staff.username); setPhone(staff.employeeProfile?.phone ?? ''); setPassword(''); setRole(staff.role); setOpen(true); }}>Tahrirlash</Button><Button variant="ghost" disabled={toggle.isPending} onClick={() => { if (window.confirm(`${staff.username} hisobini ${staff.active ? 'o‘chirish' : 'faollashtirish'}?`)) toggle.mutate(staff); }}>{staff.active ? 'O‘chirish' : 'Faollashtirish'}</Button></div></td></tr>)}</tbody></table></div>}<div className="pagination"><span>{query.data?.total ?? 0} xodim</span><div><Button variant="outline" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Oldingi</Button><span>{page}</span><Button variant="outline" disabled={!query.data || page * 20 >= query.data.total} onClick={() => setPage(value => value + 1)}>Keyingi</Button></div></div></section>
    <Drawer open={open} onOpenChange={value => { setOpen(value); if (!value) setPassword(''); }} title={selected ? 'Xodimni tahrirlash' : 'Xodim qo‘shish'}><form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate({ ...(!selected ? { username } : {}), displayName, phone, role, ...(password ? { password } : {}) }); }}>
      <Field label="Login"><input value={username} disabled={Boolean(selected)} required minLength={3} maxLength={100} pattern="[a-z0-9._-]+" onChange={event => setUsername(event.target.value.toLowerCase())} autoComplete="off" /></Field>
      <Field label="Ism-familiya"><input value={displayName} required maxLength={200} onChange={event => setDisplayName(event.target.value)} /></Field>
      <Field label="Telefon (ixtiyoriy)"><input value={phone} maxLength={30} onChange={event => setPhone(event.target.value)} /></Field>
      <Field label="Vazifa"><select value={role} onChange={event => setRole(event.target.value as Role)}>{Object.entries(roleNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label={selected ? 'Yangi parol (o‘zgartirish uchun)' : 'Parol'}><input type="password" required={!selected} minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" /></Field><p className="helper">Kamida 12 belgi. Vazifa yoki parol o‘zgarsa, mavjud seanslar bekor qilinadi.</p>
      <Button type="submit" disabled={save.isPending}>Xodimni saqlash</Button>
    </form></Drawer>
  </>;
}
