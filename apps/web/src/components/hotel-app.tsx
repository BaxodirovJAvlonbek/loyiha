'use client';
import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { BedDouble, CalendarDays, ChefHat, ClipboardList, FileText, Hotel, LayoutDashboard, LogOut, Menu, ScrollText, Settings, Users, Wallet } from 'lucide-react';
import { toast, Toaster } from 'sonner';
import { api, ApiError, setCsrf } from '../lib/api';
import { roleNames, type User } from '../lib/types';
import { Button } from './ui/button';
import { Failure, Field, Loading } from './common';
import { GuestRegister } from './guest-register';
import { Rooms } from './rooms';
import { Stays } from './stays';
import { Staff } from './staff';
import { Dashboard } from './dashboard';
import { Payments } from './payments';
import { Documents } from './documents';
import { HotelSettings } from './hotel-settings';
import { Audit } from './audit';
import { Housekeeping } from './housekeeping';
import { RoomTariffs } from './room-tariffs';
const canNavigate = () => window.dispatchEvent(new Event('hotelos:before-navigate', { cancelable: true }));
type Session = { user: User; csrfToken: string };
const loginSchema = z.object({ username: z.string().min(3, 'Login kamida 3 belgidan iborat bo‘lsin').max(100, 'Login 100 belgidan oshmasin'), password: z.string().min(1, 'Parolni kiriting').max(128, 'Parol 128 belgidan oshmasin') });

function Login() {
  const client = useQueryClient();
  const { register, handleSubmit, formState: { errors } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const login = useMutation({ mutationFn: (input: z.infer<typeof loginSchema>) => api<Session>('/auth/login', 'POST', input),
    onSuccess: session => { setCsrf(session.csrfToken); client.setQueryData(['session'], session); },
  });
  return <main className="login-layout"><div className="login-brand"><Hotel size={30} aria-hidden="true" /><strong>HotelOS</strong><p>Mehmonlar, xonalar va qabulxona ishlari — bir joyda.</p><span>Asia/Tashkent · UZS</span></div><section className="login-panel"><h1>Tizimga kirish</h1><p>Xizmat hisobingizdan foydalaning.</p><form onSubmit={handleSubmit(input => login.mutate(input))} className="form-stack" noValidate>
    <Field label="Login" error={errors.username?.message}><input {...register('username')} autoComplete="username" autoCapitalize="none" /></Field>
    <Field label="Parol" error={errors.password?.message}><input {...register('password')} type="password" autoComplete="current-password" /></Field>
    {login.error && <p role="alert" className="field-error">{login.error.message}</p>}
    <Button type="submit" disabled={login.isPending}>{login.isPending ? 'Tekshirilmoqda…' : 'Kirish'}</Button></form><p className="helper">Hisobingiz bo‘lmasa, administratorga murojaat qiling.</p></section></main>;
}

function Workspace() {
  const client = useQueryClient();
  const [view, setView] = useState('guests');
  const [menu, setMenu] = useState(false);
  const [requestedRoom, setRequestedRoom] = useState<string>();
  const navigate = (next: string) => { if (next !== view && !canNavigate()) return; setRequestedRoom(undefined); setView(next); setMenu(false); window.scrollTo(0, 0); };
  useEffect(() => {
    const room = (event: Event) => { if (!canNavigate()) return; setRequestedRoom((event as CustomEvent<string>).detail); setView('rooms'); setMenu(false); };
    const section = (event: Event) => { if (!canNavigate()) return; setView((event as CustomEvent<string>).detail); setMenu(false); };
    window.addEventListener('hotelos:room', room); window.addEventListener('hotelos:navigate', section);
    return () => { window.removeEventListener('hotelos:room', room); window.removeEventListener('hotelos:navigate', section); };
  }, []);
  const session = useQuery({ queryKey: ['session'], queryFn: async () => {
    try { const value = await api<Session>('/auth/me'); setCsrf(value.csrfToken); return value; }
    catch (error) { if (error instanceof ApiError && error.status === 401) { setCsrf(''); return null; } throw error; }
  }, retry: false, staleTime: 60000 });
  useEffect(() => {
    const expire = () => { setCsrf(''); client.setQueryData(['session'], null); client.removeQueries({ predicate: query => query.queryKey[0] !== 'session' }); setView('guests'); };
    window.addEventListener('hotelos:unauthorized', expire);
    return () => window.removeEventListener('hotelos:unauthorized', expire);
  }, [client]);
  useEffect(() => { if (session.data === null) client.removeQueries({ predicate: query => query.queryKey[0] !== 'session' }); }, [client, session.data]);
  const logout = useMutation({ mutationFn: () => api('/auth/logout', 'POST', {}), onSuccess: () => { setCsrf(''); client.setQueryData(['session'], null); client.removeQueries({ predicate: query => query.queryKey[0] !== 'session' }); setView('guests'); }, onError: (error: Error) => toast.error(error.message) });
  if (session.isPending) return <main className="session-loading"><Loading /></main>;
  if (session.error && !(session.error instanceof ApiError && session.error.status === 401)) return <main className="session-loading"><Failure error={session.error} retry={() => void session.refetch()} /></main>;
  if (!session.data) return <Login />;
  const user = session.data.user;
  if (!['ADMIN', 'RECEPTIONIST', 'HOUSEKEEPER'].includes(user.role)) return <main className="restricted"><ChefHat size={32} /><h1>{roleNames[user.role]} hisobi</h1><p>Nonushta hisobotlaridan Telegram bot orqali foydalaning. Hisobni ulash uchun administratordan bir martalik kod oling.</p><Button onClick={() => { if (canNavigate()) logout.mutate(); }} disabled={logout.isPending}>Chiqish</Button></main>;
  const activeView = user.role === 'HOUSEKEEPER' ? 'cleaning' : view;
  const nav = [
    { id: 'dashboard', label: 'Boshqaruv paneli', icon: LayoutDashboard },
    { id: 'rooms', label: 'Xonalar', icon: BedDouble }, { id: 'guests', label: 'Mijozlar', icon: Users },
    { id: 'stays', label: 'Yashashlar', icon: CalendarDays }, { id: 'cleaning', label: 'Tozalash', icon: ClipboardList },
    { id: 'payments', label: 'To‘lovlar', icon: Wallet }, { id: 'documents', label: 'Hujjatlar', icon: FileText },
    ...(user.role === 'ADMIN' ? [{ id: 'tariffs', label: 'Xonalar tariflari', icon: Wallet }, { id: 'users', label: 'Xodimlar', icon: Users }, { id: 'settings', label: 'Sozlamalar', icon: Settings }, { id: 'audit', label: 'Amallar tarixi', icon: ScrollText }] : []),
  ].filter(item => user.role !== 'HOUSEKEEPER' || item.id === 'cleaning');
  return <div className="app-shell"><a className="skip-link" href="#main">Asosiy tarkibga o‘tish</a><aside className={`sidebar ${menu ? 'is-open' : ''}`} aria-label="Asosiy menyu"><a className="brand" href="/"><Hotel size={26} /><span>HotelOS</span></a><p className="sidebar-caption">{user.role === 'HOUSEKEEPER' ? 'Tozalash xizmati' : 'Qabulxona'}</p><nav>{nav.map(item => <button key={item.id} className={activeView === item.id ? 'nav-item active' : 'nav-item'} aria-current={activeView === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}><item.icon size={18} aria-hidden="true" />{item.label}</button>)}</nav><footer><strong>Asia/Tashkent</strong><span>Hisob-kitob: UZS</span></footer></aside>
    <div className="app-content"><header className="topbar"><button className="icon-button menu-toggle" aria-label="Menyuni ochish" aria-expanded={menu} onClick={() => setMenu(value => !value)}><Menu size={22} /></button><span className="topbar-location">Mehmonxona boshqaruvi</span><div className="account"><span><strong>{user.displayName}</strong><small>{roleNames[user.role]}</small></span><Button variant="ghost" onClick={() => { if (canNavigate()) logout.mutate(); }} disabled={logout.isPending}><LogOut size={17} aria-hidden="true" /> Chiqish</Button></div></header>
      <main id="main" tabIndex={-1} className="main-content">{activeView === 'cleaning' ? <Housekeeping user={user} /> : view === 'guests' ? <GuestRegister /> : view === 'dashboard' ? <Dashboard /> : view === 'payments' ? <Payments /> : view === 'rooms' ? <Rooms key={requestedRoom} user={user} initialRoomId={requestedRoom} /> : view === 'stays' ? <Stays /> : view === 'documents' ? <Documents /> : user.role === 'ADMIN' && view === 'tariffs' ? <RoomTariffs /> : user.role === 'ADMIN' && view === 'settings' ? <HotelSettings /> : user.role === 'ADMIN' && view === 'audit' ? <Audit /> : user.role === 'ADMIN' && view === 'users' ? <Staff /> : null}</main>
    </div></div>;
}

export function HotelApp() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 5000, refetchOnWindowFocus: true } } }));
  return <QueryClientProvider client={client}><Workspace /><Toaster richColors position="bottom-right" /></QueryClientProvider>;
}
