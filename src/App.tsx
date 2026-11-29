import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Copy, Crown, DoorOpen, Home, LogOut, MessageCircle, Plus, Send,
  Shield, Swords, Trash2, Users, X, Eye, EyeOff, MoreVertical, Flag,
} from "lucide-react";
import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { hasSupabaseConfig, supabase } from "./lib/supabase";

type Room = {
  id: string;
  name: string;
  invite_code: string;
  max_members: number;
  created_at: string;
};

type Membership = {
  room_id: string;
  nickname: string;
  role: "king" | "knight";
  rooms: Room | null;
};

type RoomMember = {
  user_id: string;
  nickname: string;
  role: "king" | "knight";
};

type ChatMessage = {
  id: string;
  room_id: string;
  author_id: string;
  content: string;
  created_at: string;
  is_erased?: boolean;
};

type PendingErase = { message: ChatMessage; scope: "me" | "all" };

function App() {
  const client = supabase;
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [notice, setNotice] = useState("");


  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [activeNickname, setActiveNickname] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hiddenMessageIds, setHiddenMessageIds] = useState<string[]>([]);
  const [openMessageMenu, setOpenMessageMenu] = useState<string | null>(null);
  const [pendingErase, setPendingErase] = useState<PendingErase | null>(null);
  const [showSurrenderConfirm, setShowSurrenderConfirm] = useState(false);
  const [roomMembers, setRoomMembers] = useState<RoomMember[]>([]);
  const [roomLoading, setRoomLoading] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [sending, setSending] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [roomNickname, setRoomNickname] = useState("");
  const [roomCapacity, setRoomCapacity] = useState(10);
  const [inviteCode, setInviteCode] = useState("");
  const [joinNickname, setJoinNickname] = useState("");
  const [roomBusy, setRoomBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const noticeTimeoutRef = useRef<number | null>(null);

  function showNotice(message: string) {
    setNotice(message);
    if (noticeTimeoutRef.current !== null) {
      window.clearTimeout(noticeTimeoutRef.current);
    }
    noticeTimeoutRef.current = window.setTimeout(() => {
      setNotice("");
      noticeTimeoutRef.current = null;
    }, 2000);
  }
  const currentUser = session?.user ?? null;

  useEffect(() => {
    if (!client) {
      setAuthLoading(false);
      return;
    }

    let alive = true;
    client.auth.getSession().then(({ data }) => {
      if (alive) {
        setSession(data.session);
        setAuthLoading(false);
      }
    });

    const { data } = client.auth.onAuthStateChange((_event: AuthChangeEvent, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  const loadMemberships = useCallback(async (user: User) => {
    if (!client) return;
    const { data, error } = await client
      .from("room_members")
      .select("room_id,nickname,role,rooms(id,name,invite_code,max_members,created_at)")
      .eq("user_id", user.id)
      .order("joined_at", { ascending: false });

    if (error) {
      showNotice(error.message);
      return;
    }

    const rows = (data ?? []) as unknown as Membership[];
    setMemberships(rows.filter((item) => item.rooms));
  }, [client]);

  useEffect(() => {
    if (!client || !currentUser) {
      setMemberships([]);
      setActiveRoom(null);
      return;
    }
    void loadMemberships(currentUser);
  }, [client, currentUser, loadMemberships]);

  const loadRoomData = useCallback(async (room: Room) => {
    if (!client) return;
    setRoomLoading(true);
    const [messageResult, memberResult, hiddenResult] = await Promise.all([
      client.from("messages")
        .select("id,room_id,author_id,content,created_at,is_erased")
        .eq("room_id", room.id)
        .order("created_at", { ascending: true })
        .limit(300),
      client.from("room_members")
        .select("user_id,nickname,role")
        .eq("room_id", room.id),
      client.from("message_hidden_for")
        .select("message_id")
        .eq("user_id", currentUser!.id),
    ]);

    if (messageResult.error) showNotice(messageResult.error.message);
    else setMessages((messageResult.data ?? []) as ChatMessage[]);

    if (memberResult.error) showNotice(memberResult.error.message);
    else setRoomMembers((memberResult.data ?? []) as RoomMember[]);

    if (hiddenResult.error) showNotice(`Message actions need the database update. ${hiddenResult.error.message}`);
    else setHiddenMessageIds((hiddenResult.data ?? []).map((row) => row.message_id as string));

    setRoomLoading(false);
  }, [client, currentUser]);

  const openRoom = (room: Room, nickname: string) => {
    setActiveRoom(room);
    setActiveNickname(nickname);
    setMessages([]);
    setRoomMembers([]);
    void loadRoomData(room);
  };

  useEffect(() => {
    if (!client || !activeRoom) return;

    const channel = client
      .channel(`kingdom-room-${activeRoom.id}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "messages",
        filter: `room_id=eq.${activeRoom.id}`,
      }, (payload) => {
        if (payload.eventType === "INSERT") {
          const incoming = payload.new as ChatMessage;
          setMessages((current) => current.some((item) => item.id === incoming.id)
            ? current
            : [...current, incoming]);
        } else if (payload.eventType === "DELETE") {
          const removed = payload.old as Partial<ChatMessage>;
          if (removed.id) setMessages((current) => current.filter((item) => item.id !== removed.id));
        } else if (payload.eventType === "UPDATE") {
          const updated = payload.new as ChatMessage;
          setMessages((current) => current.map((item) => item.id === updated.id ? updated : item));
        }
      })
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "room_members",
        filter: `room_id=eq.${activeRoom.id}`,
      }, () => {
        void loadRoomData(activeRoom);
        if (currentUser) void loadMemberships(currentUser);
      })
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [client, activeRoom, currentUser, loadMemberships, loadRoomData]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const memberNames = useMemo(
    () => new Map(roomMembers.map((member) => [member.user_id, member.nickname])),
    [roomMembers],
  );

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setAuthBusy(true);
    setAuthError("");
    showNotice("");

    const cleanUsername = username.trim().toLowerCase();
    // Supabase Auth requires an email identifier internally. This address is never shown to users; keep Confirm Email disabled in Supabase so no verification email is sent.
    const internalEmail = `${cleanUsername}@users.kingdom-odyssey.com`;

    if (authMode === "signup") {
      const { data, error } = await client.auth.signUp({
        email: internalEmail,
        password,
        options: { data: { display_name: username.trim(), username: cleanUsername } },
      });
      if (error) setAuthError(error.message);
      else if (!data.session) setAuthError("Your account was created, but email confirmation is still enabled. In Supabase, turn off Confirm email under Authentication → Sign In / Providers → Email. Then sign up again.");
      else showNotice("Your account is ready. Welcome to the Kingdom.");
    } else {
      const { error } = await client.auth.signInWithPassword({
        email: internalEmail,
        password,
      });
      if (error) setAuthError("We couldn't sign you in. Check your username and password.");
    }
    setAuthBusy(false);
  }

  async function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setRoomBusy(true);
    showNotice("");

    const { data, error } = await client.rpc("create_room", {
      p_room_name: roomName.trim(),
      p_nickname: roomNickname.trim(),
      p_max_members: roomCapacity,
    });

    if (error) {
      showNotice(error.message);
    } else {
      const result = Array.isArray(data) ? data[0] : data;
      await loadMemberships(currentUser!);
      const createdRoom: Room = {
        id: result.room_id,
        name: roomName.trim(),
        invite_code: result.invite_code,
        max_members: roomCapacity,
        created_at: new Date().toISOString(),
      };
      setShowCreate(false);
      setRoomName("");
      openRoom(createdRoom, roomNickname.trim());
      showNotice("Your hall has been founded. Share its invitation code with your knights.");
    }
    setRoomBusy(false);
  }

  async function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client) return;
    setRoomBusy(true);
    showNotice("");

    const { data, error } = await client.rpc("join_room", {
      p_invite_code: inviteCode.trim(),
      p_nickname: joinNickname.trim(),
    });

    if (error) {
      showNotice(error.message);
    } else {
      await loadMemberships(currentUser!);
      const { data: roomData, error: roomError } = await client
        .from("rooms")
        .select("id,name,invite_code,max_members,created_at")
        .eq("id", data)
        .single();

      if (roomError) showNotice(roomError.message);
      else {
        setShowJoin(false);
        setInviteCode("");
        openRoom(roomData as Room, joinNickname.trim());
        showNotice("You have entered the hall.");
      }
    }
    setRoomBusy(false);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || !activeRoom || !currentUser || !messageDraft.trim() || sending) return;
    const content = messageDraft.trim();
    setSending(true);
    setMessageDraft("");

    const { error } = await client.from("messages").insert({
      room_id: activeRoom.id,
      author_id: currentUser.id,
      content,
    });

    if (error) {
      setMessageDraft(content);
      showNotice(error.message);
    }
    setSending(false);
  }

  async function copyMessage(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      showNotice("Message copied.");
    } catch {
      showNotice("Could not copy this message. Check your browser permissions.");
    }
    setOpenMessageMenu(null);
  }

  async function eraseMessage() {
    if (!client || !pendingErase || !currentUser) return;
    const { message, scope } = pendingErase;
    setPendingErase(null);
    setOpenMessageMenu(null);

    if (scope === "me") {
      const { error } = await client.from("message_hidden_for").upsert(
        { message_id: message.id, user_id: currentUser.id },
        { onConflict: "message_id,user_id", ignoreDuplicates: true },
      );
      if (error) showNotice(error.message);
      else setHiddenMessageIds((ids) => ids.includes(message.id) ? ids : [...ids, message.id]);
      return;
    }

    if (message.author_id !== currentUser.id) return;
    const { error } = await client.from("messages").update({ content: "", is_erased: true }).eq("id", message.id).eq("author_id", currentUser.id);
    if (error) showNotice(error.message);
  }

  async function surrenderHall() {
    if (!client || !activeRoom || !currentUser) return;
    const hallId = activeRoom.id;
    setShowSurrenderConfirm(false);
    const { error } = await client.rpc("surrender_room", { p_room_id: hallId });
    if (error) {
      showNotice(error.message);
      return;
    }
    setActiveRoom(null);
    setMessages([]);
    setRoomMembers([]);
    setHiddenMessageIds([]);
    await loadMemberships(currentUser);
    showNotice("The hall has been surrendered. Its gates are now closed.");
  }

  async function copyInvite(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      showNotice("Invitation code copied.");
    } catch {
      showNotice(`Invitation code: ${code}`);
    }
  }

  if (!hasSupabaseConfig) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <div className="crest"><Swords size={30} /></div>
          <p className="eyebrow">THE REALM AWAITS</p>
          <h1>Kingdom Odyssey</h1>
          <p>Supabase is not connected yet. Add the project URL and publishable key to the Vercel environment variables to open the gates.</p>
          <code>VITE_SUPABASE_URL</code>
          <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>
        </div>
      </main>
    );
  }

  if (authLoading) {
    return <main className="loading-screen"><div className="crest"><Swords size={28} /></div><p>Preparing the Kingdom…</p></main>;
  }

  if (!session) {
    return (
      <main className="auth-screen">
        <div className="auth-art" />
        <section className="auth-panel">
          <div className="crest"><Swords size={30} /></div>
          <p className="eyebrow">A REALM FOR YOUR COMPANY</p>
          <h1>Kingdom <span>Odyssey</span></h1>
          <p className="auth-intro">Gather your knights. Create a private hall. Let the stories begin.</p>
          <div className="auth-tabs">
            <button className={authMode === "login" ? "active" : ""} onClick={() => { setAuthMode("login"); setAuthError(""); }}>Sign in</button>
            <button className={authMode === "signup" ? "active" : ""} onClick={() => { setAuthMode("signup"); setAuthError(""); }}>Create account</button>
          </div>
          <form onSubmit={handleAuth} className="stack-form">
            <label>Username<input value={username} onChange={(e) => setUsername(e.target.value.replace(/\s/g, ""))} placeholder="Choose your username" minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" title="Use letters, numbers, and underscores only" autoComplete="username" required /></label>
            <label>Password<div className="password-field"><input type={showPassword ? "text" : "password"} autoComplete={authMode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" minLength={8} required /><button className="password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            {authError && <p className="form-error">{authError}</p>}
            <button className="primary-button" disabled={authBusy}>{authBusy ? "Please wait…" : authMode === "login" ? "Enter the Kingdom" : "Create your account"} <Swords size={17} /></button>
          </form>
          {notice && <p className="notice">{notice}</p>}
          <p className="fine-print"><Shield size={13} /> Private halls. Your conversations stay with their members.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-row">
          <div className="mini-crest"><Swords size={21} /></div>
          <div><strong>Kingdom Odyssey</strong><small>THE PRIVATE REALM</small></div>
        </div>
        <div className="sidebar-heading"><span>YOUR HALLS</span><span>{memberships.length}</span></div>
        <div className="room-list">
          {memberships.map((membership) => {
            const room = membership.rooms;
            if (!room) return null;
            return (
              <button key={room.id} className={activeRoom?.id === room.id ? "room-link selected" : "room-link"} onClick={() => openRoom(room, membership.nickname)}>
                <span className="room-emblem">{membership.role === "king" ? <Crown size={16} /> : <MessageCircle size={16} />}</span>
                <span className="room-link-copy"><strong>{room.name}</strong><small>{membership.role === "king" ? "Your hall" : "Knight"}</small></span>
              </button>
            );
          })}
          {memberships.length === 0 && <p className="empty-rooms">No halls yet. Found one or join a fellow knight.</p>}
        </div>
        <div className="sidebar-actions">
          <button className="outline-button" onClick={() => { setShowCreate(true); setRoomName(""); setRoomNickname(""); }}><Plus size={16} /> Conquer a hall</button>
          <button className="outline-button" onClick={() => setShowJoin(true)}><DoorOpen size={16} /> Join with code</button>
        </div>
        <div className="profile-footer">
          <div className="avatar">{String(currentUser!.user_metadata.username ?? "K").slice(0, 1).toUpperCase()}</div>
          <div className="profile-copy"><strong>{String(currentUser!.user_metadata.username ?? "Knight")}</strong><small>Logged in</small></div>
          <button className="icon-button" title="Sign out" onClick={() => void client!.auth.signOut()}><LogOut size={17} /></button>
        </div>
      </aside>

      <section className="main-panel">
        {activeRoom ? (
          <>
            <header className="chat-header">
              <button className="home-button" onClick={() => { setActiveRoom(null); setOpenMessageMenu(null); }} title="Return to home"><Home size={16} /><span>Home</span></button>
              {memberships.find((membership) => membership.room_id === activeRoom.id)?.role === "king" && (
                <button className="surrender-button" onClick={() => setShowSurrenderConfirm(true)} title="Surrender this hall"><Flag size={15} /><span>Surrender the hall</span></button>
              )}
              <div className="header-emblem"><Swords size={20} /></div>
              <div className="chat-title"><h2>{activeRoom.name}</h2><p><Users size={13} /> {roomMembers.length} {roomMembers.length === 1 ? "knight" : "knights"} in this hall</p></div>
              <button className="invite-button" onClick={() => void copyInvite(activeRoom.invite_code)}><Copy size={15} /> <span>Invite code</span></button>
            </header>
            <div className="message-area">
              <div className="message-scroll" onClick={() => setOpenMessageMenu(null)}>
                <div className="hall-welcome">
                  <div className="welcome-rule" />
                  <div className="welcome-crest"><Swords size={24} /></div>
                  <h3>{activeRoom.name}</h3>
                  <p>This is the beginning of your hall's chronicle.</p>
                  <div className="welcome-rule" />
                </div>
                {roomLoading ? <p className="loading-copy">Opening the hall…</p> : messages.filter((message) => !hiddenMessageIds.includes(message.id)).map((message) => {
                  const own = message.author_id === currentUser!.id;
                  const authorName = own ? activeNickname : memberNames.get(message.author_id) ?? "Knight";
                  return (
                    <article className={own ? "message-row own" : "message-row"} key={message.id}>
                      <div className="message-avatar">{(memberNames.get(message.author_id) ?? "?").slice(0, 1).toUpperCase()}</div>
                      <div className="message-content">
                        <div className="message-meta"><strong>{authorName}</strong><time>{new Date(message.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time></div>
                        {!message.is_erased && <div className="message-actions">
                          <button className="message-menu-trigger" title="Message options" aria-label="Message options" aria-expanded={openMessageMenu === message.id} onClick={(event) => { event.stopPropagation(); setOpenMessageMenu((id) => id === message.id ? null : message.id); }}><span aria-hidden="true">•••</span></button>
                          {openMessageMenu === message.id && <div className="message-menu" onClick={(event) => event.stopPropagation()}>
                            <button onClick={() => void copyMessage(message.content)}><Copy size={14} /> Copy</button>
                            <button onClick={() => { setPendingErase({ message, scope: "me" }); setOpenMessageMenu(null); }}><Trash2 size={14} /> Erase for me</button>
                            {own && <button className="danger-action" onClick={() => { setPendingErase({ message, scope: "all" }); setOpenMessageMenu(null); }}><Trash2 size={14} /> Erase for all</button>}
                          </div>}
                        </div>}
                        <div className={`message-bubble${message.is_erased ? " erased" : ""}`}>
                          {message.is_erased ? <p className="erased-notice">{authorName} has erased a message.</p> : <p>{message.content}</p>}
                        </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
                <div ref={bottomRef} />
              </div>
            </div>
            <form className="composer" onSubmit={sendMessage}>
              <input value={messageDraft} onChange={(e) => setMessageDraft(e.target.value)} placeholder={`Speak, ${activeNickname}…`} maxLength={2000} />
              <span className="composer-hint">Enter to send</span>
              <button className="send-button" disabled={!messageDraft.trim() || sending} title="Send message"><Send size={18} /></button>
            </form>
          </>
        ) : (
          <div className="empty-state">
            <div className="empty-state-crest"><Swords size={42} /></div>
            <p className="eyebrow">WELCOME, KNIGHT</p>
            <h1>Your next chapter<br /><span>begins here.</span></h1>
            <p>Choose one of your halls, found a new one, or enter with an invitation code.</p>
            <div className="empty-actions"><button className="primary-button" onClick={() => setShowCreate(true)}><Plus size={17} /> Conquer a hall</button><button className="outline-button" onClick={() => setShowJoin(true)}><DoorOpen size={17} /> Join a hall</button></div>
          </div>
        )}
      </section>

      {notice && <div className="toast" role="status">{notice}<button onClick={() => { if (noticeTimeoutRef.current !== null) window.clearTimeout(noticeTimeoutRef.current); noticeTimeoutRef.current = null; setNotice(""); }} aria-label="Dismiss"><X size={15} /></button></div>}

      {pendingErase && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setPendingErase(null); }}>
          <section className="modal-card confirm-card" role="dialog" aria-modal="true" aria-labelledby="erase-title">
            <div className="modal-crest"><Trash2 size={22} /></div>
            <p className="eyebrow">CONFIRM ACTION</p>
            <h2 id="erase-title">{pendingErase.scope === "me" ? "Erase this message for you?" : "Erase this message for everyone?"}</h2>
            <p className="confirm-copy">{pendingErase.scope === "me" ? "This message will disappear from your view. Other knights will still see it." : "This message will be replaced for everyone in the hall with an erased-message notice."}</p>
            <div className="confirm-actions"><button className="outline-button" onClick={() => setPendingErase(null)}>Cancel</button><button className="primary-button" onClick={() => void eraseMessage()}>OK</button></div>
          </section>
        </div>
      )}

      {showSurrenderConfirm && activeRoom && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowSurrenderConfirm(false); }}>
          <section className="modal-card confirm-card" role="dialog" aria-modal="true" aria-labelledby="surrender-title">
            <div className="modal-crest"><Flag size={22} /></div>
            <p className="eyebrow">CLOSE THIS DOMAIN</p>
            <h2 id="surrender-title">Surrender {activeRoom.name}?</h2>
            <p className="confirm-copy">This permanently deletes the hall, its messages, and its membership list for everyone. This cannot be undone.</p>
            <div className="confirm-actions"><button className="outline-button" onClick={() => setShowSurrenderConfirm(false)}>Cancel</button><button className="primary-button danger-confirm" onClick={() => void surrenderHall()}>Surrender</button></div>
          </section>
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowCreate(false); }}>
          <section className="modal-card">
            <button className="modal-close icon-button" onClick={() => setShowCreate(false)} aria-label="Close"><X size={18} /></button>
            <div className="modal-crest"><Crown size={23} /></div>
            <p className="eyebrow">ESTABLISH YOUR DOMAIN</p>
            <h2>Found a new hall</h2>
            <form className="stack-form" onSubmit={createRoom}>
              <label>Hall name<input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={50} required /></label>
              <label>Your name in this hall<input value={roomNickname} onChange={(e) => setRoomNickname(e.target.value)} maxLength={24} required /></label>
              <label>Maximum knights<select value={roomCapacity} onChange={(e) => setRoomCapacity(Number(e.target.value))}>{[2, 5, 10, 15, 20, 30, 50].map((n) => <option key={n} value={n}>{n} knights</option>)}</select></label>
              <button className="primary-button" disabled={roomBusy}>{roomBusy ? "Founding…" : "Create hall"} <Crown size={16} /></button>
            </form>
          </section>
        </div>
      )}

      {showJoin && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowJoin(false); }}>
          <section className="modal-card">
            <button className="modal-close icon-button" onClick={() => setShowJoin(false)} aria-label="Close"><X size={18} /></button>
            <div className="modal-crest"><DoorOpen size={23} /></div>
            <p className="eyebrow">AN INVITATION AWAITS</p>
            <h2>Enter a hall</h2>
            <form className="stack-form" onSubmit={joinRoom}>
              <label>Invitation code<input value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="AB12CD34EF" maxLength={10} required /></label>
              <label>Your name in this hall<input value={joinNickname} onChange={(e) => setJoinNickname(e.target.value)} placeholder="Sir Lancelot" maxLength={24} required /></label>
              <button className="primary-button" disabled={roomBusy}>{roomBusy ? "Entering…" : "Join hall"} <DoorOpen size={16} /></button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

export default App;
