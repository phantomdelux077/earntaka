import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { MessageCircle, Send, RefreshCw, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import type { Database } from "../types/supabase";

type ChatMessage = Database["public"]["Tables"]["chat_messages"]["Row"];

function countryFlag(code: string | null | undefined): string {
  const value = String(code || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(value) || value === "XX" || value === "T1") return "";
  return String.fromCodePoint(...Array.from(value, (letter) => 127397 + letter.charCodeAt(0)));
}

export default function CommunityChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("chat_messages")
      .select("id,user_id,sender_name,sender_country_code,sender_is_admin,sender_title,message,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    setMessages((data || []).reverse());
  }, []);

  useEffect(() => {
    if (!supabase) { setLoading(false); setNotice("Supabase configuration is missing."); return; }
    let alive = true;
    const client = supabase;
    void loadMessages().catch((error: unknown) => {
      if (alive) setNotice(error instanceof Error ? error.message : "Community chat could not be loaded.");
    }).finally(() => { if (alive) setLoading(false); });

    const channel = client.channel("earntaka-admin-community-chat")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, () => {
        void loadMessages().catch(() => setNotice("New messages could not be refreshed. Please reload."));
      })
      .subscribe();

    return () => {
      alive = false;
      void client.removeChannel(channel);
    };
  }, [loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || sending) return;
    const message = draft.trim();
    if (!message || message.length > 1000) return;
    setSending(true); setNotice("");
    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) throw new Error("Your admin session has expired. Please sign in again.");
      const { error } = await supabase.from("chat_messages").insert({ user_id: user.id, message });
      if (error) throw error;
      setDraft("");
      await loadMessages();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Message could not be sent.");
    } finally { setSending(false); }
  }

  return <section className="mx-auto max-w-4xl space-y-4">
    <div className="rounded-2xl border border-[#17402f] bg-[#082319] p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-400/10 text-emerald-300"><MessageCircle size={21}/></span>
        <div><h2 className="text-base font-semibold">Community chat</h2><p className="mt-1 text-xs text-slate-500">Send messages as the signed-in administrator.</p></div>
        <button type="button" onClick={() => { setLoading(true); void loadMessages().catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Refresh failed.")).finally(() => setLoading(false)); }} className="ml-auto rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white" aria-label="Refresh chat"><RefreshCw size={16}/></button>
      </div>
      <div className="mt-4 rounded-xl border border-emerald-400/15 bg-emerald-400/[0.04] p-3 text-xs leading-5 text-emerald-100/80">
        <ShieldCheck size={14} className="mr-1 inline"/> This is the shared EarnTaka room. All signed-in members can read and send messages. Your administrator badge is assigned securely by the database.
      </div>
      <div className="mt-3 flex max-h-[min(44vh,360px)] min-h-[160px] flex-col gap-2 overflow-y-auto rounded-xl border border-slate-800 bg-[#061a12] p-2 sm:p-3">
        {loading && <p className="py-8 text-center text-xs text-slate-500">Loading messages…</p>}
        {!loading && messages.length === 0 && <p className="py-10 text-center text-xs text-slate-500">No messages yet. Start the conversation with the community.</p>}
        {messages.map((item) => <article key={item.id} className={`max-w-[90%] rounded-xl border px-2.5 py-2 ${item.sender_is_admin ? "self-end border-emerald-400/25 bg-emerald-500/[0.08]" : "self-start border-slate-800 bg-[#0c3022]"}`}>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-200">
            {countryFlag(item.sender_country_code) && <span aria-label={item.sender_country_code || "Country"}>{countryFlag(item.sender_country_code)}</span>}
            <span>{item.sender_name || "EarnTaka member"}</span>
            {item.sender_is_admin && <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-emerald-300">{item.sender_title || "ADMIN"}</span>}
          </div>
          <p className="whitespace-pre-wrap break-words text-sm leading-5 text-slate-100">{item.message}</p>
          <p className="mt-1 text-right text-[10px] text-slate-500">{new Date(item.created_at).toLocaleString()}</p>
        </article>)}
        <div ref={bottomRef}/>
      </div>
      <form onSubmit={sendMessage} className="mt-3 flex items-end gap-2">
        <label className="min-w-0 flex-1"><span className="sr-only">Write a community message</span>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} rows={2} placeholder="Write a message to the community…" className="w-full resize-y rounded-xl border border-slate-700 bg-[#061a12] px-3 py-3 text-sm text-white outline-none focus:border-emerald-400"/>
        </label>
        <button disabled={sending || !draft.trim()} className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-green-600 px-4 py-3 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"><Send size={15}/>{sending ? "Sending…" : "Send"}</button>
      </form>
      <p className="mt-2 text-[10px] text-slate-600">Maximum 1,000 characters per message. A short sending cooldown helps prevent spam.</p>
      {notice && <p role="status" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs text-rose-200">{notice}</p>}
    </div>
  </section>;
}
