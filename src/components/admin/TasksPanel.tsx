import { Archive, CheckSquare, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  deleteTeamTask,
  saveTeamTask,
  updateTeamTaskStatus,
} from '../../services/firestoreService';
import { EmptyState, SlideDrawer, StatusBadge } from '../ui/DesignSystem';
import { formatDate } from '../../utils/formatters';
import type {
  ContainerShipment,
  ExportOrder,
  TeamTask,
  UserProfile,
} from '../../types/portal';

interface TasksPanelProps {
  tasks: TeamTask[];
  users: UserProfile[];
  orders: ExportOrder[];
  containers: ContainerShipment[];
  currentUser: UserProfile | null;
  onToast: (msg: string) => void;
}

export function TasksPanel({
  tasks,
  users,
  orders,
  containers,
  currentUser,
  onToast,
}: TasksPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | TeamTask['status']>('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [department, setDepartment] = useState('Sales & Export Advisory');
  const [assignedToName, setAssignedToName] = useState(currentUser?.displayName || '');
  const [priority, setPriority] = useState<TeamTask['priority']>('medium');
  const [dueDate, setDueDate] = useState(new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10));
  const [linkedCode, setLinkedCode] = useState('');
  const [saving, setSaving] = useState(false);

  const staffList = useMemo(
    () => users.filter((u) => !u.archived && u.role !== 'customer' && u.role !== 'dealer'),
    [users]
  );

  const activeTasks = useMemo(() => tasks.filter((t) => !t.archived), [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeTasks.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.assignedToName.toLowerCase().includes(q) ||
        (t.linkedCode || '').toLowerCase().includes(q)
      );
    });
  }, [activeTasks, search, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await saveTeamTask({
        title: title.trim(),
        description: linkedCode ? `[Ref: ${linkedCode}] ${description.trim()}` : description.trim(),
        department,
        assignedToName: assignedToName.trim() || currentUser?.displayName || 'Unassigned',
        linkedCode,
        priority,
        status: 'todo',
        dueDate,
        createdByUid: currentUser?.uid || '',
        createdByName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast('Task created');
      setDrawerOpen(false);
      setTitle('');
      setDescription('');
      setLinkedCode('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Team Tasks</h1>
          <p className="text-[14px] text-[#6B7280]">
            Assign and track follow-ups linked directly to orders, containers, and leads.
          </p>
        </div>
        <button type="button" onClick={() => setDrawerOpen(true)} className="auzio-btn-primary">
          <Plus className="h-4 w-4" /> New Task
        </button>
      </div>

      <div className="auzio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks, assignee, order #..."
            className="auzio-input pl-9"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | TeamTask['status'])}
          className="auzio-input w-auto"
        >
          <option value="ALL">All Statuses ({activeTasks.length})</option>
          <option value="todo">To Do</option>
          <option value="in_progress">In Progress</option>
          <option value="review">In Review</option>
          <option value="done">Done</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-6 w-6" />}
          title="No tasks yet"
          description="Create operational tasks for sales follow-ups, customs clearance, or container arrivals."
          actionLabel="Create First Task"
          onAction={() => setDrawerOpen(true)}
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
              <tr>
                <th className="px-4 py-3">Task</th>
                <th className="px-4 py-3">Assignee</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Archive</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
              {filtered.map((t) => {
                const overdue =
                  t.status !== 'done' && t.dueDate && Date.parse(t.dueDate) < Date.now() - 86400000;
                return (
                  <tr key={t.id} className="hover:bg-[#F7F8FA]">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#111827]">{t.title}</div>
                      {t.description && <div className="text-[12px] text-[#6B7280]">{t.description}</div>}
                    </td>
                    <td className="px-4 py-3.5 text-[#111827]">{t.assignedToName}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge
                        tone={
                          t.priority === 'urgent' || t.priority === 'high'
                            ? 'red'
                            : t.priority === 'medium'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        {t.priority}
                      </StatusBadge>
                    </td>
                    <td className={`px-4 py-3.5 tabular-nums ${overdue ? 'text-[#DC2626] font-semibold' : 'text-[#6B7280]'}`}>
                      {formatDate(t.dueDate)} {overdue ? '(Overdue)' : ''}
                    </td>
                    <td className="px-4 py-3.5">
                      <select
                        value={t.status}
                        onChange={async (e) => {
                          await updateTeamTaskStatus(t.id, e.target.value as TeamTask['status']);
                          onToast('Task status updated');
                        }}
                        className="h-8 rounded-lg border border-[#E5E7EB] bg-white px-2 text-[12px] font-medium"
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">In Progress</option>
                        <option value="review">Review</option>
                        <option value="done">Done</option>
                      </select>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteTeamTask(t.id);
                          onToast('Task archived');
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#6B7280] hover:text-[#DC2626]"
                        title="Archive task"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <SlideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="New Team Task"
        footer={
          <>
            <button type="button" onClick={() => setDrawerOpen(false)} className="auzio-btn-secondary">Cancel</button>
            <button type="submit" form="task-create-form" disabled={saving} className="auzio-btn-primary">
              {saving ? 'Saving...' : 'Create Task'}
            </button>
          </>
        }
      >
        <form id="task-create-form" onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Task Title *</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="auzio-input" required />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Link to Order or Container (Optional)</label>
            <select value={linkedCode} onChange={(e) => setLinkedCode(e.target.value)} className="auzio-input">
              <option value="">General task</option>
              {orders.filter((o) => !o.archived).map((o) => (
                <option key={o.id} value={o.orderNumber}>{o.orderNumber} — {o.vehicleTitle}</option>
              ))}
              {containers.map((c) => (
                <option key={c.id} value={c.containerNumber}>Container {c.containerNumber} ({c.dischargePort})</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Assign To</label>
              <select value={assignedToName} onChange={(e) => setAssignedToName(e.target.value)} className="auzio-input">
                <option value={currentUser?.displayName || ''}>{currentUser?.displayName || 'Me'}</option>
                {staffList.map((u) => (
                  <option key={u.uid} value={u.displayName}>{u.displayName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as TeamTask['priority'])} className="auzio-input">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Department</label>
              <input type="text" value={department} onChange={(e) => setDepartment(e.target.value)} className="auzio-input" />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Description</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]" />
          </div>
        </form>
      </SlideDrawer>
    </div>
  );
}
