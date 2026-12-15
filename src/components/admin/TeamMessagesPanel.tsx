import { Eraser, Hash, Paperclip, Send, Trash2, User } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isSuperAdminRole } from '../../data/permissions';
import { uploadFileAsset } from '../../lib/firebase';
import {
  clearTeamChannelMessages,
  deleteTeamChannelMessage,
  postTeamChannelMessage,
} from '../../services/firestoreService';
import { formatDateTime } from '../../utils/formatters';
import { ConfirmModal } from '../ui/DesignSystem';
import type {
  PersistedUserRole,
  TeamChannelId,
  TeamChannelMessage,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface TeamMessagesPanelProps {
  messages: TeamChannelMessage[];
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentRole?: UserRole;
  initialChannel?: TeamChannelId | null;
  initialDmPeerUid?: string | null;
  onConsumedInitialThread?: () => void;
  onToast: (msg: string) => void;
}

const CHANNELS: Array<{ id: TeamChannelId; label: string }> = [
  { id: 'general', label: 'general' },
  { id: 'sales', label: 'sales' },
  { id: 'logistics', label: 'logistics' },
  { id: 'management', label: 'management' },
];

export function TeamMessagesPanel({
  messages,
  users,
  currentUser,
  currentRole,
  initialChannel,
  initialDmPeerUid,
  onConsumedInitialThread,
  onToast,
}: TeamMessagesPanelProps) {
  const [activeChannel, setActiveChannel] = useState<TeamChannelId>('general');
  const [dmPeerUid, setDmPeerUid] = useState<string | null>(null);

  useEffect(() => {
    if (initialDmPeerUid) {
      setDmPeerUid(initialDmPeerUid);
      onConsumedInitialThread?.();
    } else if (initialChannel) {
      setDmPeerUid(null);
      setActiveChannel(initialChannel === 'operations' ? 'logistics' : initialChannel);
      onConsumedInitialThread?.();
    }
  }, [initialChannel, initialDmPeerUid, onConsumedInitialThread]);
  const [body, setBody] = useState('');
  const [uploading, setUploading] = useState(false);
  const [pendingDeleteMsg, setPendingDeleteMsg] = useState<TeamChannelMessage | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [optimisticallyDeletedIds, setOptimisticallyDeletedIds] = useState<Set<string>>(
    () => new Set()
  );

  // Strictly Super Admin / Owner only — hidden for Sales, Management, Operations, and all other roles
  const effectiveRole: UserRole = currentRole ?? currentUser?.role ?? 'visitor';
  const isSuperAdmin = isSuperAdminRole(effectiveRole, currentUser);

  const staffPeers = useMemo(
    () =>
      users.filter(
        (u) =>
          u.uid !== currentUser?.uid &&
          u.role !== 'customer' &&
          u.role !== 'dealer' &&
          !u.archived
      ),
    [users, currentUser]
  );

  const visibleMessages = useMemo(() => {
    const filtered = dmPeerUid && currentUser
      ? messages.filter(
          (m) =>
            m.channel === 'direct' &&
            ((m.senderUid === currentUser.uid && m.dmRecipientUid === dmPeerUid) ||
              (m.senderUid === dmPeerUid && m.dmRecipientUid === currentUser.uid))
        )
      : messages.filter(
          (m) =>
            m.channel === activeChannel ||
            (activeChannel === 'logistics' && m.channel === 'operations')
        );
    return filtered.filter((m) => !optimisticallyDeletedIds.has(m.id));
  }, [messages, activeChannel, dmPeerUid, currentUser, optimisticallyDeletedIds]);

  const activeThreadTitle = dmPeerUid
    ? `Direct Message — ${staffPeers.find((u) => u.uid === dmPeerUid)?.displayName || 'Teammate'}`
    : `#${activeChannel}`;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || !currentUser) return;
    const dmPeer = staffPeers.find((u) => u.uid === dmPeerUid);
    await postTeamChannelMessage({
      channel: dmPeerUid ? 'direct' : activeChannel,
      senderUid: currentUser.uid,
      senderName: currentUser.displayName || currentUser.email,
      senderRole: currentUser.role as PersistedUserRole,
      body: body.trim(),
      ...(dmPeer ? { dmRecipientUid: dmPeer.uid, dmRecipientName: dmPeer.displayName } : {}),
    });
    setBody('');
  };

  const handleAttachFile = async (file: File | null) => {
    if (!file || !currentUser) return;
    setUploading(true);
    try {
      const dmPeer = staffPeers.find((u) => u.uid === dmPeerUid);
      const up = await uploadFileAsset('team-messages', file);
      await postTeamChannelMessage({
        channel: dmPeerUid ? 'direct' : activeChannel,
        senderUid: currentUser.uid,
        senderName: currentUser.displayName || currentUser.email,
        senderRole: currentUser.role as PersistedUserRole,
        body: `Attached file: ${up.fileName} (${up.url.startsWith('http') ? up.url : 'uploaded'})`,
        ...(dmPeer ? { dmRecipientUid: dmPeer.uid, dmRecipientName: dmPeer.displayName } : {}),
      });
      onToast(`Shared ${up.fileName}`);
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmDeleteSingle = async () => {
    if (!pendingDeleteMsg || !isSuperAdmin) return;
    const target = pendingDeleteMsg;
    setDeleting(true);
    setOptimisticallyDeletedIds((prev) => {
      const next = new Set(prev);
      next.add(target.id);
      return next;
    });
    try {
      await deleteTeamChannelMessage(target.id);
      setPendingDeleteMsg(null);
      onToast('Message permanently deleted');
    } catch {
      setOptimisticallyDeletedIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      onToast('Could not delete message. Please verify Super Admin permissions.');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmClearChannel = async () => {
    if (!isSuperAdmin || visibleMessages.length === 0) return;
    const idsToClear = visibleMessages.map((m) => m.id);
    setDeleting(true);
    setOptimisticallyDeletedIds((prev) => {
      const next = new Set(prev);
      idsToClear.forEach((id) => next.add(id));
      return next;
    });
    try {
      const count = await clearTeamChannelMessages(idsToClear);
      setConfirmClearOpen(false);
      onToast(`Cleared ${count} message${count === 1 ? '' : 's'} from ${activeThreadTitle}`);
    } catch {
      setOptimisticallyDeletedIds((prev) => {
        const next = new Set(prev);
        idsToClear.forEach((id) => next.delete(id));
        return next;
      });
      onToast('Could not clear channel messages. Please verify Super Admin permissions.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[24px] font-bold text-[#111827]">Team Messages</h1>
        <p className="text-[14px] text-[#6B7280]">
          Department channels, direct messages, @mentions, and record references (#AUZ-ORD-...). Full history is preserved.
        </p>
      </div>

      <div className="auzio-card grid grid-cols-1 md:grid-cols-4 overflow-hidden min-h-[540px]">
        {/* Channel & DM Sidebar */}
        <div className="border-b md:border-b-0 md:border-r border-[#E5E7EB] bg-[#F7F8FA] p-4 space-y-5">
          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wide text-[#6B7280] mb-2">
              Channels
            </div>
            <div className="space-y-1">
              {CHANNELS.map((ch) => {
                const active = !dmPeerUid && activeChannel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setDmPeerUid(null);
                      setActiveChannel(ch.id);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[14px] font-medium cursor-pointer ${
                      active
                        ? 'bg-[#0B1B33] text-white'
                        : 'text-[#111827] hover:bg-[#E5E7EB]/60'
                    }`}
                  >
                    <Hash className="h-4 w-4" /> {ch.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wide text-[#6B7280] mb-2">
              Direct Messages
            </div>
            <div className="space-y-1 max-h-56 overflow-y-auto">
              {staffPeers.length === 0 ? (
                <p className="text-[12px] text-[#6B7280] px-2">Add staff in HR to DM teammates.</p>
              ) : (
                staffPeers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => setDmPeerUid(u.uid)}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium cursor-pointer ${
                      dmPeerUid === u.uid
                        ? 'bg-[#C8102E] text-white'
                        : 'text-[#111827] hover:bg-[#E5E7EB]/60'
                    }`}
                  >
                    <User className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{u.displayName}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Message Feed */}
        <div className="md:col-span-3 flex flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-3.5">
            <div className="font-semibold text-[#111827] truncate">{activeThreadTitle}</div>
            {isSuperAdmin && (
              <button
                type="button"
                disabled={visibleMessages.length === 0 || deleting}
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#64748B] transition-colors hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
                title={`Clear all messages in ${activeThreadTitle}`}
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear Chat
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[420px]">
            {visibleMessages.length === 0 ? (
              <p className="py-12 text-center text-[14px] text-[#6B7280]">
                No messages here yet. Mention colleagues with @name or reference an order like #AUZ-ORD-0001.
              </p>
            ) : (
              visibleMessages.map((m) => (
                <div
                  key={m.id}
                  className="group rounded-xl border border-[#E5E7EB] bg-white p-3.5 transition-colors hover:border-[#CBD5E1]"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[14px] font-semibold text-[#0B1B33]">{m.senderName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[12px] text-[#6B7280] tabular-nums">
                        {formatDateTime(m.createdAt)}
                      </span>
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteMsg(m)}
                          disabled={deleting}
                          title="Delete message permanently"
                          aria-label="Delete message"
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#94A3B8] opacity-0 transition-all group-hover:opacity-100 focus:opacity-100 hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[14px] text-[#111827] whitespace-pre-wrap">{m.body}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={handleSend} className="border-t border-[#E5E7EB] p-4 flex items-center gap-2">
            <label className="auzio-btn-secondary px-3 cursor-pointer" title="Attach file">
              <Paperclip className="h-4 w-4" />
              <input
                type="file"
                disabled={uploading}
                onChange={(e) => void handleAttachFile(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
            <input
              type="text"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={`Message ${dmPeerUid ? 'colleague' : `#${activeChannel}`}... (use @name or #AUZ-ORD-0001)`}
              className="auzio-input flex-1"
            />
            <button type="submit" disabled={!body.trim()} className="auzio-btn-primary">
              <Send className="h-4 w-4" /> Send
            </button>
          </form>
        </div>
      </div>

      {/* Super Admin Confirmation: Single Message Permanent Delete */}
      <ConfirmModal
        open={Boolean(pendingDeleteMsg)}
        danger
        busy={deleting}
        title="Delete message permanently?"
        description="This will permanently remove the message from Cloud Firestore for all staff members. This action cannot be undone."
        confirmLabel="Delete Message"
        onCancel={() => {
          if (!deleting) setPendingDeleteMsg(null);
        }}
        onConfirm={() => void handleConfirmDeleteSingle()}
      >
        {pendingDeleteMsg && (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[13px]">
            <div className="flex items-center justify-between gap-2 text-[12px] text-[#64748B] mb-1">
              <span className="font-semibold text-[#0F172A]">{pendingDeleteMsg.senderName}</span>
              <span className="tabular-nums">{formatDateTime(pendingDeleteMsg.createdAt)}</span>
            </div>
            <p className="text-[#334155] line-clamp-3 whitespace-pre-wrap">
              {pendingDeleteMsg.body}
            </p>
          </div>
        )}
      </ConfirmModal>

      {/* Super Admin Confirmation: Clear Active Channel / Thread */}
      <ConfirmModal
        open={confirmClearOpen}
        danger
        busy={deleting}
        title={`Clear ${activeThreadTitle}?`}
        description={`This will permanently batch-delete all ${visibleMessages.length} message${visibleMessages.length === 1 ? '' : 's'} in ${activeThreadTitle} from Cloud Firestore. This action cannot be undone.`}
        confirmLabel="Clear All Messages"
        onCancel={() => {
          if (!deleting) setConfirmClearOpen(false);
        }}
        onConfirm={() => void handleConfirmClearChannel()}
      />
    </div>
  );
}
