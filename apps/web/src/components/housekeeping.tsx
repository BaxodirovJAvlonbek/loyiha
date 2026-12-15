'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../lib/api';
import { dateTime, type Page, type Room, type User } from '../lib/types';
import { cleaningNames, employeeName, localToday, serviceDateLabel, taskStatusNames, type CleaningTask, type DailyPlan, type Employee } from '../lib/housekeeping-types';
import { Button } from './ui/button';
import { Drawer } from './ui/dialog';
import { Empty, Failure, Field, Loading } from './common';
import { Pager, refreshHotel, StayFinanceDialog, type FinanceSelection } from './finance';
import { MyReports, ReportCreate } from './checkout-reports';

const actionNames: Record<string, string> = { CLEANING_CREATED: 'Vazifa yaratildi', CLEANING_ASSIGNED: 'Xodim biriktirildi', CLEANING_STARTED: 'Ish boshlandi', CLEANING_COMPLETED: 'Tozalash tugallandi', CLEANING_CANCELLED: 'Vazifa bekor qilindi', CLEANING_REOPENED: 'Vazifa qayta ochildi', CLEANING_INSPECTED: 'Tekshiruv tasdiqlandi' };
export function TaskBadge({ status }: { status: CleaningTask['status'] }) { return <span className={`status task-${status}`}>{taskStatusNames[status]}</span>; }

function Assignment({ task, employees }: { task: CleaningTask; employees: Employee[] }) {
  const client = useQueryClient();
  const [assignedToId, setAssigned] = useState(task.assignedToId ?? '');
  const save = useMutation({ mutationFn: () => api(`/cleaning-tasks/${task.id}/assign`, 'PATCH', { assignedToId: assignedToId || null }),
    onSuccess: async () => { await refreshHotel(client); toast.success('Biriktirish saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  return <form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}><Field label="Tozalovchini tanlash"><select value={assignedToId} onChange={event => setAssigned(event.target.value)}><option value="">Biriktirilmagan</option>{employees.filter(employee => employee.active).map(employee => <option key={employee.id} value={employee.id}>{employeeName(employee)}</option>)}{task.assignedTo && !task.assignedTo.active && <option value={task.assignedTo.id} disabled>{employeeName(task.assignedTo)} · o‘chirilgan</option>}</select></Field><Button type="submit" disabled={save.isPending || assignedToId === (task.assignedToId ?? '')}>Biriktirishni saqlash</Button>{save.error && <p className="field-error" role="alert">{save.error.message}</p>}</form>;
}

function TaskDetail({ id, user, employees, onClose }: { id: string | null; user: User; employees: Employee[]; onClose: () => void }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['cleaning-tasks', 'detail', id], queryFn: () => api<CleaningTask>(`/cleaning-tasks/${id}`), enabled: Boolean(id), refetchInterval: 10000 });
  const action = useMutation({ mutationFn: (name: string) => api(`/cleaning-tasks/${id}/${name}`, 'POST', name === 'cancel' ? { confirm: true } : {}),
    onSuccess: async () => { await refreshHotel(client); toast.success('Vazifa holati yangilandi'); }, onError: async (error: Error) => { toast.error(error.message); await query.refetch(); } });
  const task = query.data;
  const manager = user.role !== 'HOUSEKEEPER';
  return <Drawer open={Boolean(id)} onOpenChange={open => { if (!open) onClose(); }} title="Vazifa tafsilotlari" description="Biriktirish va bajarish tarixi saqlanadi.">
    {query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : task && <div className="form-stack">
      <h3>{task.room.number}-xona · {cleaningNames[task.type]}</h3>{task.blocker && <p role="status" className="task-blocker">{task.blocker}</p>}<TaskBadge status={task.status} />
      <dl className="detail-list"><div><dt>Xizmat sanasi</dt><dd>{serviceDateLabel(task.serviceDate)}</dd></div><div><dt>Xodim</dt><dd>{employeeName(task.assignedTo)}</dd></div><div><dt>Boshlangan</dt><dd>{task.startedAt ? dateTime(task.startedAt) : 'Boshlanmagan'}</dd></div><div><dt>Tugatilgan</dt><dd>{task.completedAt ? dateTime(task.completedAt) : 'Tugallanmagan'}</dd></div><div><dt>Yakunlagan xodim</dt><dd>{task.completedBy ? employeeName(task.completedBy) : '—'}</dd></div></dl>
      {task.notes && <p className="preserve-text">{task.notes}</p>}
      {manager && ['PENDING', 'IN_PROGRESS'].includes(task.status) && <Assignment key={`${task.id}:${task.assignedToId}`} task={task} employees={employees} />}
      <div className="row-actions">
        {!manager && task.status === 'PENDING' && <Button disabled={action.isPending || Boolean(task.blocker)} onClick={() => { if (window.confirm('Bu vazifani boshlaysizmi?')) action.mutate('start'); }}>Ishni boshlash</Button>}
        {!manager && task.status === 'IN_PROGRESS' && <Button disabled={action.isPending || Boolean(task.blocker)} onClick={() => { if (window.confirm('Tozalash yakunlanganini tasdiqlaysizmi?')) action.mutate('complete'); }}>Tozalash tugallandi</Button>}
        {manager && ['PENDING', 'IN_PROGRESS'].includes(task.status) && <Button variant="outline" disabled={action.isPending} onClick={() => { if (window.confirm('Vazifani bekor qilasizmi? Tarixi saqlanadi.')) action.mutate('cancel'); }}>Vazifani bekor qilish</Button>}
        {manager && task.status === 'CANCELLED' && <Button variant="outline" disabled={action.isPending} onClick={() => { if (window.confirm('Vazifani qayta ochasizmi? Holat va yashash qayta tekshiriladi.')) action.mutate('reopen'); }}>Vazifani qayta ochish</Button>}
        {manager && task.status === 'COMPLETED' && task.type === 'FULL_CLEANING' && task.room.cleanliness === 'INSPECTION' && !task.inspectedAt && <Button disabled={action.isPending} onClick={() => { if (window.confirm('Xona tekshirilgan va yangi mehmon uchun tayyormi?')) action.mutate('inspect'); }}>Tekshiruvni tasdiqlash</Button>}
      </div>
      {action.error && <p className="field-error" role="alert">{action.error.message}</p>}
      <section><h3>Vazifa tarixi</h3><ol className="history-list">{task.history?.map(event => <li key={event.id}><strong>{actionNames[event.action] ?? 'Vazifa yangilandi'}</strong><p>{dateTime(event.createdAt)} · {event.actor ? employeeName(event.actor) : 'Tizim'}</p>{event.action === 'CLEANING_ASSIGNED' && <small>Oldingi xodim: {employeeName(employees.find(person => person.id === event.metadata?.previousAssignedToId))}<br />Yangi xodim: {employeeName(employees.find(person => person.id === event.metadata?.assignedToId))}</small>}</li>)}</ol></section>
    </div>}
  </Drawer>;
}

function ManualTask({ open, onClose, rooms, employees }: { open: boolean; onClose: () => void; rooms: Room[]; employees: Employee[] }) {
  return <Drawer open={open} onOpenChange={value => { if (!value) onClose(); }} title="Qo‘lda tozalash vazifasi" description="Xona, yashash va mavjud vazifalar serverda tekshiriladi.">{open && <ManualForm rooms={rooms} employees={employees} onDone={onClose} />}</Drawer>;
}
function ManualForm({ rooms, employees, onDone }: { rooms: Room[]; employees: Employee[]; onDone: () => void }) {
  const client = useQueryClient();
  const [roomId, setRoom] = useState('');
  const [stayId, setStay] = useState('');
  const [type, setType] = useState('LIGHT_CLEANING');
  const [date, setDate] = useState(localToday());
  const [assigned, setAssigned] = useState('');
  const [notes, setNotes] = useState('');
  const detail = useQuery({ queryKey: ['rooms', roomId], queryFn: () => api<Room>(`/rooms/${roomId}`), enabled: Boolean(roomId) });
  const save = useMutation({ mutationFn: () => api('/cleaning-tasks', 'POST', { roomId, stayId, type, serviceDate: date, notes, ...(assigned ? { assignedToId: assigned } : {}) }),
    onSuccess: async () => { await refreshHotel(client); toast.success('Vazifa yaratildi'); onDone(); }, onError: (error: Error) => toast.error(error.message) });
  return <form className="form-stack" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <Field label="Xona"><select required value={roomId} onChange={event => { setRoom(event.target.value); setStay(''); }}><option value="">Xonani tanlang</option>{rooms.filter(room => room.sellable).map(room => <option key={room.id} value={room.id}>{room.number}-xona</option>)}</select></Field>
    <Field label="Tozalash turi"><select value={type} onChange={event => { setType(event.target.value); setStay(''); }}><option value="LIGHT_CLEANING">Yengil tozalash</option><option value="FULL_CLEANING">To‘liq tozalash</option></select></Field>
    {detail.error && <Failure error={detail.error} retry={() => void detail.refetch()} />}
    <Field label="Tegishli yashash"><select required value={stayId} onChange={event => setStay(event.target.value)}><option value="">Yashashni tanlang</option>{detail.data?.stays.filter(stay => stay.status === (type === 'FULL_CLEANING' ? 'CHECKED_OUT' : 'ACTIVE')).map(stay => <option key={stay.id} value={stay.id}>{dateTime(stay.actualCheckIn)} · {stay.status === 'ACTIVE' ? 'Faol' : 'Ketish tasdiqlangan'}</option>)}</select></Field>
    <Field label="Xizmat sanasi"><input type="date" required min={localToday()} value={date} onChange={event => setDate(event.target.value)} /></Field>
    <Field label="Biriktiriladigan xodim"><select value={assigned} onChange={event => setAssigned(event.target.value)}><option value="">Hozircha biriktirilmagan</option>{employees.filter(employee => employee.active).map(employee => <option key={employee.id} value={employee.id}>{employeeName(employee)}</option>)}</select></Field>
    <Field label="Vazifa izohi"><textarea rows={3} maxLength={2000} value={notes} onChange={event => setNotes(event.target.value)} /></Field><p className="helper">Pasport yoki moliyaviy maʼlumotlarni izohga kiritmang. Ketish kutilayotgan xonaga oddiy yengil tozalash berilmaydi.</p>
    {save.error && <p className="field-error" role="alert">{save.error.message}</p>}<Button type="submit" disabled={save.isPending || !stayId}>Vazifani yaratish</Button>
  </form>;
}

export function Housekeeping({ user }: { user: User }) {
  const client = useQueryClient();
  const manager = user.role !== 'HOUSEKEEPER';
  const [date, setDate] = useState(localToday());
  const [tableMode, setTableMode] = useState(false);
  const [tab, setTab] = useState('today');
  const [allHistory, setAllHistory] = useState(true);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [taskId, setTask] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [reportOpen, setReport] = useState(false);
  const [reportStayId, setReportStay] = useState('');
  const [finance, setFinance] = useState<FinanceSelection | null>(null);
  const queryString = new URLSearchParams({ page: String(page), sort: manager ? 'serviceDate' : 'status', scope: tab === 'history' ? 'history' : ['all', 'completed', 'pending', 'progress'].includes(tab) ? 'all' : 'plan',
    ...(['all', 'completed', 'pending', 'progress'].includes(tab) || (tab === 'history' && allHistory) ? {} : { serviceDate: date }),
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '')),
    ...(tab === 'completed' ? { status: 'COMPLETED' } : tab === 'pending' ? { status: 'PENDING' } : tab === 'progress' ? { status: 'IN_PROGRESS' } : {}),
    ...(tab === 'full' ? { type: 'FULL_CLEANING' } : tab === 'light' ? { type: 'LIGHT_CLEANING' } : {}),
  }).toString();
  const plan = useQuery({ queryKey: ['housekeeping', 'plan', date], queryFn: () => api<DailyPlan>(`/housekeeping/daily-plan?serviceDate=${date}`), refetchInterval: 10000 });
  const tasks = useQuery({ queryKey: ['cleaning-tasks', queryString], queryFn: () => api<Page<CleaningTask> & { counts: { pending: number; inProgress: number; completed: number } }>(`/cleaning-tasks?${queryString}`), enabled: tab !== 'waiting', refetchInterval: 10000 });
  const rooms = useQuery({ queryKey: ['rooms'], queryFn: () => api<Room[]>('/rooms'), enabled: manager });
  const employees = useQuery({ queryKey: ['housekeeping', 'assignees'], queryFn: () => api<Employee[]>('/housekeeping/assignees?includeInactive=true'), enabled: manager });
  const policy = useQuery({ queryKey: ['housekeeping', 'policy'], queryFn: () => api<{ inspectionEnabled: boolean }>('/housekeeping/policy'), enabled: user.role === 'ADMIN' });
  const generate = useMutation({ mutationFn: () => api('/cleaning-tasks/generate-daily', 'POST', { serviceDate: date }), onSuccess: async () => { await refreshHotel(client); toast.success('Bugungi reja yangilandi'); }, onError: (error: Error) => toast.error(error.message) });
  const execute = useMutation({ mutationFn: ({ id, action }: { id: string; action: string }) => api(`/cleaning-tasks/${id}/${action}`, 'POST', {}), onSuccess: async () => { await refreshHotel(client); toast.success('Vazifa holati yangilandi'); }, onError: async (error: Error) => { toast.error(error.message); await refreshHotel(client); } });
  const setPolicy = useMutation({ mutationFn: (inspectionEnabled: boolean) => api('/housekeeping/policy', 'PATCH', { inspectionEnabled }), onSuccess: async () => { await refreshHotel(client); toast.success('Tekshiruv tartibi saqlandi'); }, onError: (error: Error) => toast.error(error.message) });
  const filter = (key: string, value: string) => { setFilters(current => ({ ...current, [key]: value })); setPage(1); };
  const roomOptions = manager ? rooms.data ?? [] : Array.from(new Map(tasks.data?.items.map(task => [task.roomId, task.room]) ?? []).values());
  const activateTab = (next: string) => { setTab(next); setPage(1); setFilters(current => ({ ...current, status: '' })); };
  const tabs = [['today', 'Bugungi vazifalar'], ['all', 'Barcha vazifalar'], ['pending', 'Kutilmoqda'], ['progress', 'Bajarilmoqda'], ['completed', 'Tugallangan'], ['full', 'To‘liq tozalash'], ['light', 'Yengil tozalash'], ['waiting', 'Ketish kutilmoqda'], ['history', 'Tarix']];
  return <>
    <div className="page-heading"><div><h1>{manager ? 'Tozalash' : 'Mening vazifalarim'}</h1><p>{manager ? 'Kunlik reja, biriktirish va bajarish nazorati' : 'Sizga biriktirilgan vazifalar va ketish bildirishnomalari'}</p></div><div className="row-actions">{manager ? <Button disabled={date !== localToday() || generate.isPending} onClick={() => generate.mutate()}>Bugungi rejani yaratish</Button> : <Button onClick={() => { setReportStay(''); setReport(true); }}>Mehmon ketganini bildirish</Button>}{user.role === 'ADMIN' && <Button variant="outline" onClick={() => setManual(true)}>Vazifa qo‘shish</Button>}</div></div>
    <div className="row-actions"><Button variant="outline" aria-pressed={tableMode} onClick={() => setTableMode(value => !value)}>{tableMode ? 'Vazifa kartalari' : 'Jadval ko‘rinishi'}</Button></div><div className="cleaning-date"><Field label="Xizmat sanasini tanlash"><input type="date" required value={date} onChange={event => { if (event.target.value) { setDate(event.target.value); setAllHistory(false); if (tab !== 'history') setTab('today'); setPage(1); } }} /></Field><p className="helper">Toshkent vaqti. Tanlangan sananing vazifalari joriy holati bilan ko‘rsatiladi; oldingi sanadagi xona bandligi tiklanmaydi.</p></div>
    {plan.isPending ? <Loading /> : plan.error ? <Failure error={plan.error} retry={() => void plan.refetch()} /> : <dl className="cleaning-kpis" aria-label="Tozalash ko‘rsatkichlari">{[['Kutilmoqda', (['all', 'history', 'completed', 'pending', 'progress'].includes(tab) ? tasks.data?.counts : plan.data.counts)?.pending ?? 0], ['Bajarilmoqda', (['all', 'history', 'completed', 'pending', 'progress'].includes(tab) ? tasks.data?.counts : plan.data.counts)?.inProgress ?? 0], ['Tugallangan', (['all', 'history', 'completed', 'pending', 'progress'].includes(tab) ? tasks.data?.counts : plan.data.counts)?.completed ?? 0], ['Ketish kutilmoqda', plan.data.counts.awaitingCheckout]].map(([name, count]) => <div key={name}><dt>{name}</dt><dd>{count}</dd></div>)}</dl>}
    <div className="cleaning-tabs" role="tablist" aria-label="Tozalash bo‘limlari">{tabs.map(([key, label]) => <button key={key} id={`cleaning-tab-${key}`} type="button" role="tab" tabIndex={tab === key ? 0 : -1} onKeyDown={event => { const index = tabs.findIndex(([value]) => value === tab); const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : -1; if (next >= 0) { event.preventDefault(); activateTab(tabs[next]![0]!); document.getElementById(`cleaning-tab-${tabs[next]![0]}`)?.focus(); } }} aria-selected={tab === key} aria-controls="cleaning-panel" onClick={() => activateTab(key!)}>{label}{plan.data && ['full', 'light', 'waiting'].includes(key!) && <span className="tab-count">{key === 'full' ? plan.data.counts.full : key === 'light' ? plan.data.counts.light : plan.data.counts.awaitingCheckout}</span>}</button>)}</div>
    <div className="row-actions"><Button variant="outline" onClick={() => { setFilters({}); setPage(1); setAllHistory(true); setTab('all'); }}>Filtrlarni tozalash</Button></div><p className="helper">{['all', 'completed', 'pending', 'progress'].includes(tab) || (tab === 'history' && allHistory) ? 'Barcha sanalardagi saqlangan vazifalar ko‘rsatilmoqda.' : `${date} xizmat sanasi bo‘yicha reja. Oldingi vazifalarni Barcha vazifalar yoki Tarix bo‘limida qidiring.`} Ro‘yxat va xonalar har 10 soniyada yangilanadi.</p>
    <section id="cleaning-panel" role="tabpanel" aria-labelledby={`cleaning-tab-${tab}`} className="workspace">
      {tab === 'waiting' ? plan.isPending ? <Loading /> : plan.error ? <Failure error={plan.error} retry={() => void plan.refetch()} /> : !plan.data.awaitingCheckout.length ? <Empty>Ketishi kutilayotgan tasdiqlanmagan yashash yo‘q.</Empty> : <><p className="helper table-note waiting-note">Bu xonalar band qoladi. Tasdiqlangan ketishsiz to‘liq tozalash, oddiy yengil tozalash yoki yangi joylashtirish qilinmaydi.</p><div className="table-scroll"><table><thead><tr><th>Xona</th><th>Qavat</th><th>Mehmonlar</th><th>Rejadagi ketish</th><th>Holat</th><th>Amal</th></tr></thead><tbody>{plan.data.awaitingCheckout.map(stay => <tr key={stay.id}><td>{stay.room.number}</td><td>{stay.room.floor}</td><td>{stay._count.guests} kishi</td><td>{dateTime(stay.plannedCheckOut)}</td><td>Band · ketish kutilmoqda</td><td><Button variant="outline" onClick={() => { if (manager) setFinance({ stayId: stay.id, intent: 'checkout' }); else { setReportStay(stay.id); setReport(true); } }}>{manager ? 'Ketishni tekshirish' : 'Ketishni bildirish'}</Button></td></tr>)}</tbody></table></div></> : <>
        <details className="task-filter-disclosure" open={manager || tableMode}><summary>Vazifalarni qidirish va filtrlash</summary><div className="housekeeping-filters"><Field label="Xona yoki xodimni qidirish"><input value={filters.search ?? ''} maxLength={100} onChange={event => filter('search', event.target.value)} /></Field><Field label="Xona bo‘yicha"><select value={filters.roomId ?? ''} onChange={event => filter('roomId', event.target.value)}><option value="">Barcha xonalar</option>{roomOptions.map(room => <option key={room.id} value={room.id}>{room.number}-xona</option>)}</select></Field><Field label="Qavat"><select value={filters.floor ?? ''} onChange={event => filter('floor', event.target.value)}><option value="">Barcha qavatlar</option><option value="1">1-qavat</option><option value="2">2-qavat</option></select></Field>
          <Field label="Tozalash turi bo‘yicha"><select value={tab === 'full' ? 'FULL_CLEANING' : tab === 'light' ? 'LIGHT_CLEANING' : filters.type ?? ''} disabled={tab === 'full' || tab === 'light'} onChange={event => filter('type', event.target.value)}><option value="">Barcha turlar</option>{Object.entries(cleaningNames).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></Field><Field label="Vazifa holati"><select disabled={['completed', 'pending', 'progress'].includes(tab)} value={tab === 'completed' ? 'COMPLETED' : tab === 'pending' ? 'PENDING' : tab === 'progress' ? 'IN_PROGRESS' : filters.status ?? ''} onChange={event => filter('status', event.target.value)}><option value="">Barcha holatlar</option>{Object.entries(taskStatusNames).filter(([key]) => tab !== 'history' || ['COMPLETED', 'CANCELLED'].includes(key)).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></Field>
          {manager && <Field label="Biriktirilgan xodim"><select value={filters.assignedToId ?? ''} onChange={event => filter('assignedToId', event.target.value)}><option value="">Barcha xodimlar</option><option value="unassigned">Biriktirilmagan</option>{employees.data?.map(employee => <option key={employee.id} value={employee.id}>{employeeName(employee)}{employee.active ? '' : ' · o‘chirilgan'}</option>)}</select></Field>}
          <Field label="Saralash"><select value={filters.sort ?? (manager ? 'serviceDate' : 'status')} onChange={event => filter('sort', event.target.value)}><option value="serviceDate">Xizmat sanasi</option><option value="room">Xona raqami</option><option value="status">Vazifa holati</option><option value="createdAt">Yaratilgan vaqt</option><option value="startedAt">Boshlangan vaqt</option><option value="completedAt">Tugatilgan vaqt</option></select></Field><Field label="Saralash yo‘nalishi"><select value={filters.direction ?? 'asc'} onChange={event => filter('direction', event.target.value)}><option value="asc">O‘sish tartibida</option><option value="desc">Kamayish tartibida</option></select></Field>
          {tab === 'history' && <label className="checkbox-row"><input type="checkbox" checked={allHistory} onChange={event => { setAllHistory(event.target.checked); setPage(1); }} /><span>Barcha sanalardagi tarix</span></label>}
        </div></details>
        {employees.error && <Failure error={employees.error} retry={() => void employees.refetch()} />}{rooms.error && manager && <Failure error={rooms.error} retry={() => void rooms.refetch()} />}
        {tasks.isPending ? <Loading /> : tasks.error ? <Failure error={tasks.error} retry={() => void tasks.refetch()} /> : !tasks.data.items.length ? <Empty>Bu sana va filtrlar bo‘yicha vazifa topilmadi. Oldingi ishlar uchun Tarix yoki Barcha vazifalarni oching; Filtrlarni tozalash orqali cheklovlarni olib tashlang.</Empty> : <div className="table-scroll"><table className={`cleaning-table ${!tableMode && tab !== 'history' ? 'task-card-view' : ''} ${manager || tableMode ? '' : 'worker-task-table'}`}><thead><tr><th>Xona</th><th>Qavat</th><th>Tozalash turi</th><th>Sana</th><th>Xodim</th><th>Holat</th><th>Boshlangan vaqt</th><th>Tugatilgan vaqt</th><th>Amallar</th></tr></thead><tbody>{tasks.data.items.map(task => <tr key={task.id}><td data-label="Xona" aria-label={`${task.room.number}-xona`}><strong>{task.room.number}-xona</strong></td><td data-label="Qavat">{task.room.floor}</td><td data-label="Tozalash turi">{cleaningNames[task.type]}</td><td data-label="Sana">{serviceDateLabel(task.serviceDate)}</td><td data-label="Xodim">{employeeName(task.assignedTo)}</td><td data-label="Holat"><TaskBadge status={task.status} /></td><td data-label="Boshlangan vaqt">{task.startedAt ? dateTime(task.startedAt) : '—'}</td><td data-label="Tugatilgan vaqt">{task.completedAt ? dateTime(task.completedAt) : '—'}</td><td data-label="Amallar">{task.blocker && <p className="task-blocker" role="status">{task.blocker}</p>}{execute.error && execute.variables?.id === task.id && <p role="alert" className="field-error">{execute.error.message}</p>}<div className="row-actions">{manager && ['PENDING', 'IN_PROGRESS'].includes(task.status) && <Button variant="outline" onClick={() => setTask(task.id)}>{task.assignedToId ? 'Qayta biriktirish' : 'Xodimga biriktirish'}</Button>}{!manager && ['PENDING', 'IN_PROGRESS'].includes(task.status) && <Button disabled={execute.isPending || Boolean(task.blocker)} onClick={() => { const action = task.status === 'PENDING' ? 'start' : 'complete'; if (window.confirm(action === 'start' ? `${task.room.number}-xonada ishni boshlaysizmi?` : `${task.room.number}-xona tozalanganini tasdiqlaysizmi?`)) execute.mutate({ id: task.id, action }); }}>{task.status === 'PENDING' ? 'Ishni boshlash' : 'Tozalash tugallandi'}</Button>}<Button variant="ghost" onClick={() => setTask(task.id)}>Vazifa tafsilotlari</Button></div></td></tr>)}</tbody></table></div>}
        {tasks.data && <Pager page={page} total={tasks.data.total} onChange={setPage} />}
      </>}
    </section>
    {user.role === 'ADMIN' && <details className="inspection-policy"><summary>Tozalashdan keyingi tekshiruv tartibi</summary>{policy.error ? <Failure error={policy.error} retry={() => void policy.refetch()} /> : policy.data && <label className="checkbox-row"><input type="checkbox" checked={policy.data.inspectionEnabled} disabled={setPolicy.isPending} onChange={event => { if (window.confirm('To‘liq tozalashdan keyingi tekshiruv tartibini o‘zgartirasizmi?')) setPolicy.mutate(event.target.checked); }} /><span>To‘liq tozalashdan keyin qabulxona tekshiruvi talab qilinsin</span></label>}</details>}
    {manager ? null : <MyReports />}
    <TaskDetail key={taskId ?? 'closed'} id={taskId} user={user} employees={employees.data ?? []} onClose={() => setTask(null)} />
    {user.role === 'ADMIN' && <ManualTask open={manual} onClose={() => setManual(false)} rooms={rooms.data ?? []} employees={employees.data ?? []} />}
    {!manager && <ReportCreate open={reportOpen} initialStayId={reportStayId} onClose={() => setReport(false)} />}
    {manager && <StayFinanceDialog selection={finance} onClose={() => setFinance(null)} />}
  </>;
}

export function RoomCleaning({ roomId, user }: { roomId: string; user?: User }) {
  const client = useQueryClient();
  const reconcile = useMutation({ mutationFn: () => api(`/housekeeping/rooms/${roomId}/reconcile`, 'POST', { confirm: true }), onSuccess: async () => { await refreshHotel(client); toast.success('Yakunlangan tozalash tekshirildi. Xona tayyor'); }, onError: (error: Error) => toast.error(error.message) });
  const reopen = useMutation({ mutationFn: (id: string) => api(`/cleaning-tasks/${id}/reopen`, 'POST', {}), onSuccess: async () => { await refreshHotel(client); toast.success('Vazifa qayta ochildi'); }, onError: (error: Error) => toast.error(error.message) });
  const query = useQuery({ queryKey: ['cleaning-tasks', 'room', roomId], queryFn: () => api<Page<CleaningTask>>(`/cleaning-tasks?roomId=${roomId}&scope=all&pageSize=10&sort=createdAt&direction=desc`), refetchInterval: 10000 });
  return <section><h3>Tozalash holati va tarixi</h3>{query.isPending ? <Loading /> : query.error ? <Failure error={query.error} retry={() => void query.refetch()} /> : !query.data.items.length ? <p className="helper">Tozalash vazifalari hali yo‘q.</p> : <ol className="room-cleaning-history">{query.data.items.map(task => <li key={task.id}><strong>{cleaningNames[task.type]} · {serviceDateLabel(task.serviceDate)}</strong><TaskBadge status={task.status} /><span>{employeeName(task.assignedTo)}</span><small>{task.startedAt ? `Boshlandi: ${dateTime(task.startedAt)}` : 'Hali boshlanmagan'}{task.completedAt ? ` · Tugadi: ${dateTime(task.completedAt)}` : ''}</small>{user?.role === 'ADMIN' && task.status === 'CANCELLED' && task.type === 'FULL_CLEANING' && <Button variant="outline" disabled={reopen.isPending} onClick={() => { if (window.confirm('Bekor qilingan to‘liq tozalashni qayta ochasizmi? Server asl yashash, bandlik va boshqa vazifalarni tekshiradi. Tarix saqlanadi.')) reopen.mutate(task.id); }}>To‘liq tozalashni qayta ochish</Button>}</li>)}</ol>}{user?.role === 'ADMIN' && query.data?.items.some(task => task.room.cleanliness === 'INSPECTION') && <Button disabled={reconcile.isPending} onClick={() => { if (window.confirm('Asl tozalash yakuni, audit va bandlik tekshirilib, xona tayyor deb belgilanadi. Davom etasizmi?')) reconcile.mutate(); }}>Yakunlangan tozalashni tekshirib xonani tayyorlash</Button>}{reconcile.error && <p role="alert" className="field-error">{reconcile.error.message}</p>}{reopen.error && <p role="alert" className="field-error">{reopen.error.message}</p>}{user && <Button variant="outline" onClick={() => window.dispatchEvent(new CustomEvent('hotelos:navigate', { detail: 'cleaning' }))}>Tozalash vazifalarini boshqarish</Button>}</section>;
}
