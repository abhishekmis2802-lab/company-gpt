import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { chatApi, errorMessage } from '../services/api.js';
import { useAuth, isStaff } from '../context/AuthContext.jsx';
import { Button, ErrorBox, Spinner } from '../components/ui.jsx';

function AssistantMessage({ m, onFeedback }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(m.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="flex items-start gap-3">
      <img src="/favicon.png" alt="" className="mt-1 h-7 w-7 shrink-0 rounded-full border bg-white p-1" />
      <div className="min-w-0 flex-1">
        <div className="prose-chat"><ReactMarkdown>{String(m.text || '').replace(/<br\s*\/?>/gi, '\n')}</ReactMarkdown></div>
        <div className="mt-2 flex items-center gap-1 text-xs">
          <button onClick={copy} className="rounded-md px-2 py-1 text-slate-500 hover:bg-slate-100">{copied ? 'Copied' : 'Copy'}</button>
          <button aria-label="Helpful" aria-pressed={m.feedback === 1} onClick={() => onFeedback(m, 1)} className={`rounded-md px-2 py-1 hover:bg-slate-100 ${m.feedback === 1 ? 'bg-green-100' : ''}`}>👍</button>
          <button aria-label="Not helpful" aria-pressed={m.feedback === -1} onClick={() => onFeedback(m, -1)} className={`rounded-md px-2 py-1 hover:bg-slate-100 ${m.feedback === -1 ? 'bg-red-100' : ''}`}>👎</button>
        </div>
      </div>
    </div>
  );
}

export default function Chat() {
  const { id } = useParams();
  const nav = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [convs, setConvs] = useState([]);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [error, setError] = useState('');
  const [showList, setShowList] = useState(false);
  const bottom = useRef(null);

  const refreshList = useCallback(() => chatApi.history().then((d) => setConvs(d.items)).catch(() => {}), []);
  useEffect(() => { refreshList(); }, [refreshList]);

  useEffect(() => {
    setError('');
    if (!id) { setMessages([]); return; }
    setLoadingConv(true);
    chatApi.get(id).then((d) => setMessages(d.messages)).catch((e) => setError(errorMessage(e))).finally(() => setLoadingConv(false));
  }, [id]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, sending]);

  const send = async (text) => {
    const q = text.trim();
    if (!q || sending) return;
    setError('');
    setInput('');
    setSending(true);
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, sender: 'user', text: q }]);
    try {
      const d = await chatApi.send(q, id);
      setMessages((m) => [...m, { ...d.message }]);
      if (!id) nav(`/chat/${d.conversationId}`, { replace: true });
      refreshList();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  };

  const feedback = async (m, rating) => {
    try {
      await chatApi.feedback(m.id, rating);
      setMessages((all) => all.map((x) => (x.id === m.id ? { ...x, feedback: rating } : x)));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  // Question passed from the dashboard (search box / suggested questions)
  const prefilled = useRef(false);
  useEffect(() => {
    const q = location.state?.prefill;
    if (q && !id && !prefilled.current) {
      prefilled.current = true;
      nav('/chat', { replace: true, state: null });
      send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remove = async (cid) => {
    if (!window.confirm('Delete this conversation?')) return;
    await chatApi.remove(cid);
    if (cid === id) nav('/chat');
    refreshList();
  };

  return (
    <div className="flex h-full">
      <aside className={`${showList ? 'block' : 'hidden'} absolute z-10 h-full w-64 shrink-0 overflow-y-auto border-r bg-white p-3 md:static md:block`}>
        <Button className="mb-3 w-full" onClick={() => { nav('/chat'); setShowList(false); }}>+ New chat</Button>
        {convs.length === 0 && <p className="px-2 text-sm text-slate-400">No conversations yet</p>}
        <ul className="space-y-1">
          {convs.map((c) => (
            <li key={c.id} className={`group flex items-center rounded-lg ${c.id === id ? 'bg-brand-50' : 'hover:bg-slate-100'}`}>
              <button className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm" onClick={() => { nav(`/chat/${c.id}`); setShowList(false); }}>{c.title}</button>
              <button aria-label="Delete conversation" className="px-2 text-slate-400 opacity-0 hover:text-red-600 group-hover:opacity-100 focus:opacity-100" onClick={() => remove(c.id)}>✕</button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b bg-white px-4 py-2 md:hidden">
          <button className="rounded border px-2 py-1 text-sm" onClick={() => setShowList(!showList)}>Conversations</button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-6 md:px-6"><div className="mx-auto max-w-3xl space-y-7">
          {loadingConv && <Spinner label="Loading conversation" />}
          {!loadingConv && messages.length === 0 && (
            <div className="mx-auto mt-16 max-w-md text-center">
              <h2 className="text-xl font-semibold">{isStaff(user) ? 'Ask about company knowledge' : 'How can we help you today?'}</h2>
              <p className="mt-2 text-sm text-slate-500">Answers come only from approved company documents you have access to.</p>
            </div>
          )}
          {messages.map((m) =>
            m.sender === 'user' ? (
              <div key={m.id} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap rounded-3xl bg-slate-100 px-5 py-2.5 text-[0.95rem] leading-relaxed text-slate-900">{m.text}</div></div>
            ) : (
              <AssistantMessage key={m.id} m={m} onFeedback={feedback} />
            ),
          )}
          {sending && (
            <div className="flex items-center gap-3" role="status" aria-label="Thinking">
              <img src="/favicon.png" alt="" className="h-7 w-7 shrink-0 rounded-full border bg-white p-1" />
              <span className="flex items-center gap-1"><span className="cg-dot" /><span className="cg-dot" /><span className="cg-dot" /></span>
            </div>
          )}
          <div ref={bottom} />
        </div></div>
        <div className="bg-white px-3 pb-4 pt-2 md:px-6">
          <div className="mx-auto max-w-3xl">
            <ErrorBox message={error} />
            <form
              className="mt-2 flex items-end gap-2 rounded-3xl border border-slate-300 bg-white px-4 py-2 shadow-sm focus-within:border-brand-500 focus-within:ring-1 focus-within:ring-brand-500"
              onSubmit={(e) => { e.preventDefault(); send(input); }}
            >
              <label className="sr-only" htmlFor="msg">Message</label>
              <textarea
                id="msg"
                rows={1}
                maxLength={2000}
                value={input}
                onChange={(e) => { setInput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`; }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }}
                placeholder="Ask anything about your company documents…"
                className="max-h-40 min-h-[32px] flex-1 resize-none bg-transparent py-1 text-[0.95rem] focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={sending || !input.trim()}
                className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                ↑
              </button>
            </form>
            <p className="mt-2 text-center text-xs text-slate-400">Answers come only from approved company documents. Please double-check important values.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
