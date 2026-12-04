import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Cookies from 'js-cookie';
import { toast } from 'react-toastify';
import { Search, X } from 'lucide-react';
import { getApiError } from '../../utils/apiError';

// Admin view of every trainer offer and session (read-only).
// Backend (TRAINERS_VIEW): GET /v1/admin/trainers/activity/sessions, /sessions/:id, /offers

type Person = { _id: string; name: string; phone: string; photo: string | null } | null;
type Gym = { _id: string; name: string; area: string } | null;

type SessionRow = {
    _id: string;
    status: 'booked' | 'started' | 'completed' | 'cancelled';
    noShow: boolean;
    date: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
    amount: number;
    paymentStatus: 'pending' | 'processing' | 'paid' | 'due';
    paymentError: string;
    cancelledBy: 'user' | 'trainer' | 'system' | null;
    cancelReason: string;
    user: Person;
    trainer: Person;
    gym: Gym;
    rating: number | null;
    createdAt: string;
};

type SessionDetail = SessionRow & {
    otpAttempts: number;
    startedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    paidAt: string | null;
    review: { rating: number; comment: string; isHidden: boolean; createdAt: string } | null;
    offer: { rounds: number; rangeKm: number; amountHistory: { amount: number; at: string }[]; trainersNotified: number; createdAt: string; acceptedAt: string | null } | null;
    payments: { _id: string; type: string; amount: number; status: string; commissionPercentage?: number; createdAt: string }[];
    messages: { _id: string; senderRole: 'user' | 'trainer'; text: string; createdAt: string }[];
};

type OfferRow = {
    _id: string;
    status: 'open' | 'accepted' | 'expired' | 'cancelled';
    date: string;
    startTime: string;
    endTime: string;
    amount: number;
    firstAmount: number;
    rounds: number;
    rangeKm: number;
    trainersNotified: number;
    user: Person;
    acceptedBy: Person;
    sessionId: string | null;
    gym: Gym;
    createdAt: string;
};

const API = `${import.meta.env.VITE_API_LIVEHOST}/v1/admin/trainers/activity`;
const PAGE_SIZE = 20;
const SESSION_TABS = ['', 'booked', 'started', 'completed', 'cancelled'] as const;
const OFFER_TABS = ['', 'open', 'accepted', 'expired', 'cancelled'] as const;

const authHeaders = () => ({ token: Cookies.get('token') || '' });
const label = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : 'All');
const rupees = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const prettyDate = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTime = (v?: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '---');
const time12 = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

const STATUS_STYLE: Record<string, string> = {
    booked: 'bg-blue-100 text-blue-700',
    started: 'bg-purple-100 text-purple-700',
    completed: 'bg-green-100 text-green-700',
    cancelled: 'bg-gray-200 text-gray-700',
    open: 'bg-yellow-100 text-yellow-800',
    accepted: 'bg-green-100 text-green-700',
    expired: 'bg-gray-200 text-gray-700',
};
const PAYMENT_STYLE: Record<string, string> = {
    pending: 'text-gray-500',
    processing: 'text-blue-600',
    paid: 'text-green-700',
    due: 'text-red-600 font-semibold',
};

const Badge = ({ text, className }: { text: string; className?: string }) => (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${className || 'bg-gray-100 text-gray-700'}`}>{text}</span>
);

const PersonCell = ({ p }: { p: Person }) =>
    p ? (
        <div>
            <div className="font-medium">{p.name}</div>
            <div className="text-xs text-gray-500">+91 {p.phone}</div>
        </div>
    ) : (
        <span className="text-gray-400">---</span>
    );

const cancelText = (s: SessionRow) =>
    s.noShow ? 'No-show (nobody started it)' : s.cancelledBy ? `By ${s.cancelledBy}${s.cancelReason ? `: ${s.cancelReason}` : ''}` : '';

export default function TrainerActivity() {
    const [view, setView] = useState<'sessions' | 'offers'>('sessions');
    const [status, setStatus] = useState('');
    const [payment, setPayment] = useState('');
    const [noShowOnly, setNoShowOnly] = useState(false);
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [page, setPage] = useState(1);

    const [sessions, setSessions] = useState<SessionRow[]>([]);
    const [offers, setOffers] = useState<OfferRow[]>([]);
    const [counts, setCounts] = useState<Record<string, number>>({});
    const [paymentDue, setPaymentDue] = useState<{ count: number; amount: number } | null>(null);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [detail, setDetail] = useState<SessionDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const params: Record<string, string | number> = { page, limit: PAGE_SIZE };
            if (status) params.status = status;
            if (search) params.search = search;
            if (from) params.from = from;
            if (to) params.to = to;
            if (view === 'sessions') {
                if (payment) params.payment = payment;
                if (noShowOnly) params.noShow = 'true';
            }
            const { data } = await axios.get(`${API}/${view}`, { headers: authHeaders(), params });
            if (view === 'sessions') {
                setSessions(data.data.items);
                setPaymentDue(data.data.paymentDue);
            } else {
                setOffers(data.data.items);
            }
            setCounts(data.data.counts || {});
            setTotal(data.data.total);
        } catch (error) {
            toast.error(getApiError(error));
        } finally {
            setLoading(false);
        }
    }, [view, status, payment, noShowOnly, search, from, to, page]);

    useEffect(() => {
        load();
    }, [load]);

    const switchView = (next: 'sessions' | 'offers') => {
        setView(next);
        setStatus('');
        setPayment('');
        setNoShowOnly(false);
        setPage(1);
    };

    const openSession = async (id: string) => {
        setDetailLoading(true);
        try {
            const { data } = await axios.get(`${API}/sessions/${id}`, { headers: authHeaders() });
            setDetail(data.data);
        } catch (error) {
            toast.error(getApiError(error));
        } finally {
            setDetailLoading(false);
        }
    };

    const tabs = view === 'sessions' ? SESSION_TABS : OFFER_TABS;
    const allCount = Object.values(counts).reduce((a, b) => a + b, 0);
    const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);

    return (
        <div className="p-6">
            <h1 className="text-2xl font-bold text-[#113354] dark:text-white">Trainer Sessions & Offers</h1>
            <p className="CRM-Page-Structure mb-4 mt-1">
                Dashboard / <span className="CRM-Page-Name">Trainer Sessions</span>
            </p>

            <div className="mb-4 flex gap-2">
                {(['sessions', 'offers'] as const).map((v) => (
                    <button
                        key={v}
                        className={`rounded px-4 py-2 text-sm font-medium ${view === v ? 'bg-[#113354] text-white' : 'border border-gray-300 bg-white dark:bg-transparent'}`}
                        onClick={() => switchView(v)}
                    >
                        {v === 'sessions' ? 'Sessions' : 'Offers'}
                    </button>
                ))}
            </div>

            {view === 'sessions' && paymentDue && paymentDue.count > 0 && (
                <button
                    className="mb-4 w-full rounded border border-red-200 bg-red-50 p-3 text-left text-sm text-red-700"
                    onClick={() => {
                        setStatus('completed');
                        setPayment('due');
                        setPage(1);
                    }}
                >
                    {paymentDue.count} completed {paymentDue.count === 1 ? 'session has' : 'sessions have'} payment due ({rupees(paymentDue.amount)}): the user's wallet was short.
                    Tap to see them.
                </button>
            )}

            <div className="mb-3 flex flex-wrap gap-2">
                {tabs.map((t) => (
                    <button
                        key={t || 'all'}
                        className={`rounded-full px-3 py-1 text-sm ${status === t ? 'bg-[#113354] text-white' : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'}`}
                        onClick={() => {
                            setStatus(t);
                            setPage(1);
                        }}
                    >
                        {label(t)} ({t ? counts[t] || 0 : allCount})
                    </button>
                ))}
            </div>

            <div className="mb-4 flex flex-wrap items-end gap-3">
                <form
                    className="flex items-center rounded border border-gray-300 bg-white px-2 dark:bg-transparent"
                    onSubmit={(e) => {
                        e.preventDefault();
                        setSearch(searchInput.trim());
                        setPage(1);
                    }}
                >
                    <Search size={16} className="text-gray-400" />
                    <input
                        className="w-64 bg-transparent px-2 py-2 text-sm outline-none"
                        placeholder="User or trainer name / phone"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => {
                                setSearchInput('');
                                setSearch('');
                                setPage(1);
                            }}
                        >
                            <X size={16} className="text-gray-400" />
                        </button>
                    )}
                </form>
                <label className="text-xs text-gray-500">
                    From
                    <input type="date" className="ml-1 rounded border border-gray-300 px-2 py-1.5 text-sm dark:bg-transparent" value={from} onChange={(e) => (setFrom(e.target.value), setPage(1))} />
                </label>
                <label className="text-xs text-gray-500">
                    To
                    <input type="date" className="ml-1 rounded border border-gray-300 px-2 py-1.5 text-sm dark:bg-transparent" value={to} onChange={(e) => (setTo(e.target.value), setPage(1))} />
                </label>
                {view === 'sessions' && (
                    <>
                        <select className="rounded border border-gray-300 px-2 py-2 text-sm dark:bg-transparent" value={payment} onChange={(e) => (setPayment(e.target.value), setPage(1))}>
                            <option value="">Any payment</option>
                            <option value="pending">Not charged yet</option>
                            <option value="paid">Paid</option>
                            <option value="due">Payment due</option>
                            <option value="processing">Processing</option>
                        </select>
                        <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={noShowOnly} onChange={(e) => (setNoShowOnly(e.target.checked), setPage(1))} />
                            No-shows only
                        </label>
                    </>
                )}
            </div>

            <div className="overflow-x-auto rounded border border-gray-200 bg-white dark:border-gray-700 dark:bg-transparent">
                <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-800">
                        {view === 'sessions' ? (
                            <tr>
                                <th className="px-3 py-2">When</th>
                                <th className="px-3 py-2">Gym</th>
                                <th className="px-3 py-2">User</th>
                                <th className="px-3 py-2">Trainer</th>
                                <th className="px-3 py-2">Amount</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Payment</th>
                                <th className="px-3 py-2">Rating</th>
                            </tr>
                        ) : (
                            <tr>
                                <th className="px-3 py-2">When</th>
                                <th className="px-3 py-2">Gym</th>
                                <th className="px-3 py-2">User</th>
                                <th className="px-3 py-2">Offer</th>
                                <th className="px-3 py-2">Rounds</th>
                                <th className="px-3 py-2">Trainers reached</th>
                                <th className="px-3 py-2">Status</th>
                                <th className="px-3 py-2">Accepted by</th>
                            </tr>
                        )}
                    </thead>
                    <tbody>
                        {loading ? (
                            <tr>
                                <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                                    Loading…
                                </td>
                            </tr>
                        ) : view === 'sessions' ? (
                            sessions.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                                        No sessions found
                                    </td>
                                </tr>
                            ) : (
                                sessions.map((s) => (
                                    <tr key={s._id} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800" onClick={() => openSession(s._id)}>
                                        <td className="px-3 py-2">
                                            <div>{prettyDate(s.date)}</div>
                                            <div className="text-xs text-gray-500">
                                                {time12(s.startTime)} – {time12(s.endTime)}
                                            </div>
                                        </td>
                                        <td className="px-3 py-2">{s.gym?.name || '---'}</td>
                                        <td className="px-3 py-2">
                                            <PersonCell p={s.user} />
                                        </td>
                                        <td className="px-3 py-2">
                                            <PersonCell p={s.trainer} />
                                        </td>
                                        <td className="px-3 py-2">{rupees(s.amount)}</td>
                                        <td className="px-3 py-2">
                                            <Badge text={s.noShow ? 'No-show' : label(s.status)} className={s.noShow ? 'bg-orange-100 text-orange-700' : STATUS_STYLE[s.status]} />
                                            {s.status === 'cancelled' && <div className="mt-1 max-w-[200px] truncate text-xs text-gray-500" title={cancelText(s)}>{cancelText(s)}</div>}
                                        </td>
                                        <td className={`px-3 py-2 ${PAYMENT_STYLE[s.paymentStatus]}`}>{s.status === 'cancelled' ? '---' : label(s.paymentStatus)}</td>
                                        <td className="px-3 py-2">{s.rating ? `${s.rating}★` : '---'}</td>
                                    </tr>
                                ))
                            )
                        ) : offers.length === 0 ? (
                            <tr>
                                <td colSpan={8} className="px-3 py-8 text-center text-gray-500">
                                    No offers found
                                </td>
                            </tr>
                        ) : (
                            offers.map((o) => (
                                <tr
                                    key={o._id}
                                    className={`border-t border-gray-100 dark:border-gray-700 ${o.sessionId ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800' : ''}`}
                                    onClick={() => o.sessionId && openSession(o.sessionId)}
                                >
                                    <td className="px-3 py-2">
                                        <div>{prettyDate(o.date)}</div>
                                        <div className="text-xs text-gray-500">
                                            {time12(o.startTime)} – {time12(o.endTime)}
                                        </div>
                                    </td>
                                    <td className="px-3 py-2">{o.gym?.name || '---'}</td>
                                    <td className="px-3 py-2">
                                        <PersonCell p={o.user} />
                                    </td>
                                    <td className="px-3 py-2">
                                        {rupees(o.amount)}
                                        {o.firstAmount !== o.amount && <div className="text-xs text-gray-500">raised from {rupees(o.firstAmount)}</div>}
                                        <div className="text-xs text-gray-500">{o.rangeKm} km range</div>
                                    </td>
                                    <td className="px-3 py-2">{o.rounds}</td>
                                    <td className="px-3 py-2">{o.trainersNotified}</td>
                                    <td className="px-3 py-2">
                                        <Badge text={label(o.status)} className={STATUS_STYLE[o.status]} />
                                    </td>
                                    <td className="px-3 py-2">
                                        <PersonCell p={o.acceptedBy} />
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            <div className="mt-3 flex items-center justify-between text-sm text-gray-500">
                <span>{total} total</span>
                <div className="flex items-center gap-2">
                    <button className="rounded border border-gray-300 px-3 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                        Previous
                    </button>
                    <span>
                        Page {page} of {pages}
                    </span>
                    <button className="rounded border border-gray-300 px-3 py-1 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                        Next
                    </button>
                </div>
            </div>

            {(detail || detailLoading) && (
                <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={() => setDetail(null)}>
                    <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-5 dark:bg-[#0e1726]" onClick={(e) => e.stopPropagation()}>
                        {detailLoading || !detail ? (
                            <div className="h-24 animate-pulse rounded bg-gray-200" />
                        ) : (
                            <>
                                <div className="mb-4 flex items-start justify-between">
                                    <div>
                                        <h2 className="text-lg font-semibold text-[#113354] dark:text-white">
                                            {detail.gym?.name || 'Session'} · {rupees(detail.amount)}
                                        </h2>
                                        <p className="text-sm text-gray-500">
                                            {prettyDate(detail.date)}, {time12(detail.startTime)} – {time12(detail.endTime)} ({detail.durationMinutes} min)
                                        </p>
                                    </div>
                                    <button onClick={() => setDetail(null)}>
                                        <X size={20} />
                                    </button>
                                </div>

                                <div className="mb-4 flex flex-wrap gap-2">
                                    <Badge text={detail.noShow ? 'No-show' : label(detail.status)} className={detail.noShow ? 'bg-orange-100 text-orange-700' : STATUS_STYLE[detail.status]} />
                                    {detail.status !== 'cancelled' && <Badge text={`Payment: ${label(detail.paymentStatus)}`} />}
                                </div>
                                {detail.status === 'cancelled' && <p className="mb-3 text-sm text-gray-600">{cancelText(detail)}</p>}
                                {detail.paymentStatus === 'due' && detail.paymentError && <p className="mb-3 text-sm text-red-600">Last charge failed: {detail.paymentError}</p>}

                                <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
                                    <div className="rounded border border-gray-200 p-3 dark:border-gray-700">
                                        <p className="mb-1 text-xs uppercase text-gray-500">User</p>
                                        <PersonCell p={detail.user} />
                                    </div>
                                    <div className="rounded border border-gray-200 p-3 dark:border-gray-700">
                                        <p className="mb-1 text-xs uppercase text-gray-500">Trainer</p>
                                        <PersonCell p={detail.trainer} />
                                    </div>
                                </div>

                                <h3 className="mb-1 font-semibold">Timeline</h3>
                                <ul className="mb-4 space-y-0.5 text-sm text-gray-600">
                                    {detail.offer && <li>Offer sent: {dateTime(detail.offer.createdAt)} ({detail.offer.rounds} {detail.offer.rounds === 1 ? 'round' : 'rounds'}, {detail.offer.trainersNotified} trainers reached, {detail.offer.rangeKm} km)</li>}
                                    {detail.offer && detail.offer.amountHistory.length > 1 && <li>Price: {detail.offer.amountHistory.map((a) => rupees(a.amount)).join(' → ')}</li>}
                                    {detail.offer?.acceptedAt && <li>Accepted: {dateTime(detail.offer.acceptedAt)}</li>}
                                    {detail.startedAt && <li>Started with OTP: {dateTime(detail.startedAt)}</li>}
                                    {detail.otpAttempts > 0 && <li>Wrong OTP tries: {detail.otpAttempts}</li>}
                                    {detail.completedAt && <li>Completed: {dateTime(detail.completedAt)}</li>}
                                    {detail.paidAt && <li>Paid: {dateTime(detail.paidAt)}</li>}
                                    {detail.cancelledAt && <li>Cancelled: {dateTime(detail.cancelledAt)}</li>}
                                </ul>

                                {detail.payments.length > 0 && (
                                    <>
                                        <h3 className="mb-1 font-semibold">Payment rows</h3>
                                        <ul className="mb-4 space-y-0.5 text-sm text-gray-600">
                                            {detail.payments.map((p) => (
                                                <li key={p._id}>
                                                    {p.type === 'trainer-payment' ? 'User paid' : 'Commission'} {rupees(p.amount)} · {p.status}
                                                    {p.type === 'trainer-payment' && p.commissionPercentage !== undefined ? ` (${p.commissionPercentage}% commission)` : ''}
                                                </li>
                                            ))}
                                        </ul>
                                    </>
                                )}

                                {detail.review && (
                                    <>
                                        <h3 className="mb-1 font-semibold">Review</h3>
                                        <p className="mb-4 text-sm">
                                            {'★'.repeat(detail.review.rating)}
                                            {'☆'.repeat(5 - detail.review.rating)} {detail.review.isHidden && <Badge text="Hidden" />}
                                            {detail.review.comment && <span className="mt-1 block whitespace-pre-line text-gray-600">{detail.review.comment}</span>}
                                        </p>
                                    </>
                                )}

                                <h3 className="mb-1 font-semibold">Chat ({detail.messages.length})</h3>
                                {detail.messages.length === 0 ? (
                                    <p className="text-sm text-gray-500">No messages</p>
                                ) : (
                                    <div className="space-y-2 rounded border border-gray-200 p-3 dark:border-gray-700">
                                        {detail.messages.map((m) => (
                                            <div key={m._id} className={`flex ${m.senderRole === 'trainer' ? 'justify-end' : ''}`}>
                                                <div className={`max-w-[80%] rounded px-3 py-1.5 text-sm ${m.senderRole === 'trainer' ? 'bg-blue-50 dark:bg-blue-900/30' : 'bg-gray-100 dark:bg-gray-800'}`}>
                                                    <div className="text-[10px] uppercase text-gray-500">
                                                        {m.senderRole} · {dateTime(m.createdAt)}
                                                    </div>
                                                    <div className="whitespace-pre-line">{m.text}</div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
