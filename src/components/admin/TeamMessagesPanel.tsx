import { Hash, Paperclip, Send, User } from 'lucide-react';
import { useMemo, useState } from 'react';
import { uploadFileAsset } from '../../lib/firebase';
import { postTeamChannelMessage } from '../../services/firestoreService';
import { formatDateTime } from '../../utils/formatters';
import type {
  PersistedUserRole,
  TeamChannelId,
  TeamChannelMessage,
  UserProfile,
} from '../../types/portal';

interface TeamMessagesPanelProps {
  messages: TeamChannelMessage[];
  users: UserProfile[];
  currentUser: UserProfile | null;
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
  onToast,
}: TeamMessagesPanelProps) {
  const [activeChannel, setActiveChannel] = useState<TeamChannelId>('general');
  const [dmPeerUid, setDmPeerUid] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [uploading, setUploading] = useState(false);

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
    if (dmPeerUid && currentUser) {
      return messages.filter(
        (m) =>
          m.channel === 'direct' &&
          ((m.senderUid === currentUser.uid && m.dmRecipientUid === dmPeerUid) ||
            (m.senderUid === dmPeerUid && m.dmRecipientUid === currentUser.uid))
      );
    }
    return messages.filter(
      (m) =>
        m.channel === activeChannel ||
        (activeChannel === 'logistics' && m.channel === 'operations')
    );
  }, [messages, activeChannel, dmPeerUid, currentUser]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || !currentUser) return;
    const dmPeer = staffPeers.find((u) => u.uid === dmPeerUid);
    await postTeamChannelMessage({
      channel: dmPeerUid ? 'direct' : activeChannel,
      senderUid: currentUser.uid,
      senderName: currentUser.displayName || currentUser.email,
      senderRole: currentUser.role as PersistedUserRole,
      body: dmPeer ? `[DM to ${dmPeer.displayName}] ${body.trim()}` : body.trim(),
    });
    setBody('');
  };

  const handleAttachFile = async (file: File | null) => {
    if (!file || !currentUser) return;
    setUploading(true);
    try {
      const up = await uploadFileAsset('team-messages', file);
      await postTeamChannelMessage({
        channel: dmPeerUid ? 'direct' : activeChannel,
        senderUid: currentUser.uid,
        senderName: currentUser.displayName || currentUser.email,
        senderRole: currentUser.role as PersistedUserRole,
        body: `Attached file: ${up.fileName} (${up.url.startsWith('http') ? up.url : 'uploaded'})`,
      });
      onToast(`Shared ${up.fileName}`);
    } finally {
      setUploading(false);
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
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[14px] font-medium ${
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
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium ${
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
          <div className="border-b border-[#E5E7EB] px-5 py-3.5 font-semibold text-[#111827]">
            {dmPeerUid
              ? `Direct Message — ${staffPeers.find((u) => u.uid === dmPeerUid)?.displayName || 'Teammate'}`
              : `#${activeChannel}`}
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[420px]">
            {visibleMessages.length === 0 ? (
              <p className="py-12 text-center text-[14px] text-[#6B7280]">
                No messages here yet. Mention colleagues with @name or reference an order like #AUZ-ORD-0001.
              </p>
            ) : (
              visibleMessages.map((m) => (
                <div key={m.id} className="rounded-xl border border-[#E5E7EB] bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[14px] font-semibold text-[#0B1B33]">{m.senderName}</span>
                    <span className="text-[12px] text-[#6B7280] tabular-nums">
                      {formatDateTime(m.createdAt)}
                    </span>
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
    </div>
  );
}
