import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Cookies from 'js-cookie';
import Swal from 'sweetalert2';
import { toast } from 'react-toastify';
import { Badge } from 'antd';
import { Check, Eye, FileText, Search, X, Ban, RotateCcw } from 'lucide-react';
import { getApiError } from '../../utils/apiError';
import TrainerReviews, { TrainerRating } from './TrainerReviews';

/* ================= TYPES ================= */

type TrainerStatus = 'pending' | 'approved' | 'rejected';

type TrainerRow = {
    _id: string;
    name: string;
    phone: string;
    avatar?: string;
    profileImage?: string;
    isBlocked: boolean;
    status: TrainerStatus;
    specializations: string[];
    experienceYears: number;
    documentsCount: number;
    submittedAt: string | null;
    reviewedAt: string | null;
    rejectionReason: string;
    createdAt: string;
};

type TrainerDocument = {
    _id: string;
    type: 'certificate' | 'experience' | 'id_proof' | 'other';
    url: string;
    fileName: string;
    isPdf: boolean;
    uploadedAt: string;
};

type TrainerDetail = TrainerRow & {
    bio: string;
    languages: string[];
    gender: string | null;
    lastLogin: string | null;
    referralCode?: string;
    referredCount: number;
    wallet: number;
    coins: number;
    totalEarnings: number;
    qrReady: boolean;
    /** Users' ratings (visible reviews only) */
    rating?: TrainerRating;
    reviewedBy: { name: string; email: string } | null;
    documents: TrainerDocument[];
};

type Counts = { pending: number; approved: number; rejected: number };

/* ================= HELPERS ================= */

const API = `${import.meta.env.VITE_API_LIVEHOST}/v1/admin/trainers`;
const BLOCK_API = `${import.meta.env.VITE_API_LIVEHOST}/v1/admin/approve`;
const PAGE_SIZE = 10;

const authHeaders = () => ({ token: Cookies.get('token') || '' });

const hasPermission = (perm: string): boolean => {
    try {
        if (JSON.parse(localStorage.getItem('isSuperAdmin') || 'false')) return true;
        return (JSON.parse(localStorage.getItem('permissions') || '[]') as string[]).includes(perm);
    } catch {
        return false;
    }
};

const formatDate = (value?: string | null) =>
    value
        ? new Date(value).toLocaleString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
          })
        : '---';

const DOC_LABELS: Record<TrainerDocument['type'], string> = {
    certificate: 'Certificate',
    experience: 'Experience proof',
    id_proof: 'ID proof',
    other: 'Other',
};

const STATUS_STYLES: Record<TrainerStatus, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    approved: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
};

const confirmColor = () => getComputedStyle(document.documentElement).getPropertyValue('--yellow-color').trim() || '#F5A524';

/* ================= DETAIL PANEL ================= */

const TrainerDetailPanel = ({
    trainerId,
    onClose,
    onApprove,
    onReject,
    onToggleBlock,
}: {
    trainerId: string;
    onClose: () => void;
    onApprove: (t: TrainerRow) => void;
    onReject: (t: TrainerRow) => void;
    onToggleBlock: (t: TrainerRow) => void;
}) => {
    const [detail, setDetail] = useState<TrainerDetail | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        setLoading(true);
        axios
            .get(`${API}/${trainerId}`, { headers: authHeaders() })
            .then(({ data }) => active && setDetail(data.data))
            .catch((error) => {
                toast.error(getApiError(error));
                onClose();
            })
            .finally(() => active && setLoading(false));
        return () => {
            active = false;
        };
    }, [trainerId, onClose]);

    // After a review is hidden / shown again: refresh the average without the skeleton
    const reloadRating = useCallback(() => {
        axios
            .get(`${API}/${trainerId}`, { headers: authHeaders() })
            .then(({ data }) => setDetail(data.data))
            .catch(() => {});
    }, [trainerId]);

    return (
        <div className="fixed inset-0 z-[999] flex justify-end bg-black/40" onClick={onClose}>
            <div className="h-full w-full max-w-xl overflow-y-auto bg-white dark:bg-[#0e1726] p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-[#113354] dark:text-white">Trainer details</h2>
                    <button onClick={onClose} className="rounded-full p-1 hover:bg-gray-100" aria-label="Close">
                        <X size={20} />
                    </button>
                </div>

                {loading || !detail ? (
                    <div className="mt-6 grid gap-3">
                        {[...Array(6)].map((_, i) => (
                            <div key={i} className="h-6 rounded bg-gray-200" />
                        ))}
                    </div>
                ) : (
                    <div className="mt-6 grid gap-5">
                        <div className="flex items-center gap-4">
                            <img src={detail.profileImage || detail.avatar} alt="" className="h-16 w-16 rounded-full object-cover bg-gray-100" />
                            <div>
                                <p className="text-lg font-semibold">{detail.name}</p>
                                <p className="text-gray-600">+91 {detail.phone}</p>
                                <div className="mt-1 flex gap-2">
                                    <span className={`rounded px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[detail.status]}`}>{detail.status}</span>
                                    {detail.isBlocked && <span className="rounded bg-gray-800 px-2 py-0.5 text-xs font-medium text-white">Blocked</span>}
                                </div>
                            </div>
                        </div>

                        {detail.status === 'rejected' && detail.rejectionReason && (
                            <div className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                                <strong>Rejected:</strong> {detail.rejectionReason}
                            </div>
                        )}

                        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                            <dt className="text-gray-500">Experience</dt>
                            <dd>{detail.experienceYears} years</dd>
                            <dt className="text-gray-500">Specializations</dt>
                            <dd>{detail.specializations.join(', ') || '---'}</dd>
                            <dt className="text-gray-500">Languages</dt>
                            <dd>{detail.languages.join(', ') || '---'}</dd>
                            <dt className="text-gray-500">Gender</dt>
                            <dd>{detail.gender || '---'}</dd>
                            <dt className="text-gray-500">Signed up</dt>
                            <dd>{formatDate(detail.createdAt)}</dd>
                            <dt className="text-gray-500">Submitted</dt>
                            <dd>{formatDate(detail.submittedAt)}</dd>
                            <dt className="text-gray-500">Reviewed</dt>
                            <dd>
                                {formatDate(detail.reviewedAt)}
                                {detail.reviewedBy ? ` by ${detail.reviewedBy.name || detail.reviewedBy.email}` : ''}
                            </dd>
                            <dt className="text-gray-500">Referral code</dt>
                            <dd>
                                {detail.referralCode || '---'} ({detail.referredCount} referred)
                            </dd>
                            <dt className="text-gray-500">Wallet</dt>
                            <dd>₹{(detail.wallet ?? 0).toLocaleString('en-IN')}</dd>
                            <dt className="text-gray-500">Total earned</dt>
                            <dd>₹{(detail.totalEarnings ?? 0).toLocaleString('en-IN')}</dd>
                            <dt className="text-gray-500">Coins</dt>
                            <dd>{detail.coins ?? 0}</dd>
                        </dl>

                        <div>
                            <h3 className="mb-1 font-semibold text-[#113354] dark:text-white">Bio</h3>
                            <p className="whitespace-pre-line text-sm text-gray-700 dark:text-gray-300">{detail.bio || '---'}</p>
                        </div>

                        <div>
                            <h3 className="mb-2 font-semibold text-[#113354] dark:text-white">Documents ({detail.documents.length})</h3>
                            {detail.documents.length === 0 ? (
                                <p className="text-sm text-gray-500">No documents uploaded.</p>
                            ) : (
                                <div className="grid grid-cols-2 gap-3">
                                    {detail.documents.map((doc) => (
                                        <a
                                            key={doc._id}
                                            href={doc.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="group rounded border border-gray-200 p-2 hover:shadow-md"
                                            title="Open full size"
                                        >
                                            {doc.isPdf ? (
                                                <div className="flex h-32 items-center justify-center rounded bg-gray-50">
                                                    <FileText size={40} className="text-gray-500" />
                                                </div>
                                            ) : (
                                                <img src={doc.url} alt={doc.fileName} className="h-32 w-full rounded object-cover" />
                                            )}
                                            <p className="mt-1 text-xs font-medium">{DOC_LABELS[doc.type]}</p>
                                            <p className="truncate text-xs text-gray-500">{doc.fileName || 'file'}</p>
                                        </a>
                                    ))}
                                </div>
                            )}
                        </div>

                        {detail.status === 'approved' && (
                            <TrainerReviews
                                trainerId={detail._id}
                                rating={detail.rating}
                                canManage={hasPermission('TRAINER_REVIEWS_MANAGE')}
                                confirmColor={confirmColor}
                                onChanged={reloadRating}
                            />
                        )}

                        <div className="flex flex-wrap gap-3 border-t pt-4">
                            {detail.status === 'pending' && hasPermission('TRAINERS_APPROVE') && (
                                <>
                                    <button className="btn bg-green-600 text-white hover:bg-green-700 px-4 py-2 rounded" onClick={() => onApprove(detail)}>
                                        Approve
                                    </button>
                                    <button className="btn bg-red-600 text-white hover:bg-red-700 px-4 py-2 rounded" onClick={() => onReject(detail)}>
                                        Reject
                                    </button>
                                </>
                            )}
                            {hasPermission('PEOPLE_BLOCK') && (
                                <button className="btn border border-gray-400 px-4 py-2 rounded hover:bg-gray-100" onClick={() => onToggleBlock(detail)}>
                                    {detail.isBlocked ? 'Unblock' : 'Block'}
                                </button>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

/* ================= PAGE ================= */

export default function ManageTrainers() {
    const [activeTab, setActiveTab] = useState<TrainerStatus>('pending');
    const [trainers, setTrainers] = useState<TrainerRow[]>([]);
    const [counts, setCounts] = useState<Counts>({ pending: 0, approved: 0, rejected: 0 });
    const [loading, setLoading] = useState(true);
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [viewId, setViewId] = useState<string | null>(null);

    const canApprove = hasPermission('TRAINERS_APPROVE');
    const canBlock = hasPermission('PEOPLE_BLOCK');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const { data } = await axios.get(API, {
                headers: authHeaders(),
                params: { status: activeTab, page, limit: PAGE_SIZE, ...(search && { search }) },
            });
            setTrainers(data.data.trainers);
            setCounts(data.data.counts);
            setTotalPages(Math.max(data.data.pagination.totalPages, 1));
        } catch (error) {
            toast.error(getApiError(error));
        } finally {
            setLoading(false);
        }
    }, [activeTab, page, search]);

    useEffect(() => {
        load();
    }, [load]);

    // Acting on the last row of the last page leaves that page empty
    useEffect(() => {
        if (page > totalPages) setPage(totalPages);
    }, [page, totalPages]);

    const closeDetail = useCallback(() => setViewId(null), []);

    const approve = async (trainer: TrainerRow) => {
        const result = await Swal.fire({
            title: `Approve ${trainer.name}?`,
            text: 'Users will be able to see and book this trainer.',
            icon: 'question',
            showCancelButton: true,
            confirmButtonColor: confirmColor(),
            cancelButtonColor: '#d33',
            confirmButtonText: 'Yes, approve',
        });
        if (!result.isConfirmed) return;

        try {
            const { data } = await axios.post(`${API}/${trainer._id}/approve`, {}, { headers: authHeaders() });
            toast.success(data.message);
            setViewId(null);
            load();
        } catch (error) {
            toast.error(getApiError(error));
        }
    };

    const reject = async (trainer: TrainerRow) => {
        const result = await Swal.fire({
            title: `Reject ${trainer.name}?`,
            input: 'textarea',
            inputLabel: 'Reason (the trainer will see this)',
            inputPlaceholder: 'e.g. Certificate photo is blurry, please upload a clear one',
            inputAttributes: { maxlength: '300' },
            showCancelButton: true,
            confirmButtonColor: confirmColor(),
            cancelButtonColor: '#d33',
            confirmButtonText: 'Reject',
            inputValidator: (value) => (!value || value.trim().length < 5 ? 'Please write a reason (at least 5 characters)' : undefined),
        });
        if (!result.isConfirmed) return;

        try {
            const { data } = await axios.post(`${API}/${trainer._id}/reject`, { reason: result.value.trim() }, { headers: authHeaders() });
            toast.success(data.message);
            setViewId(null);
            load();
        } catch (error) {
            toast.error(getApiError(error));
        }
    };

    const toggleBlock = async (trainer: TrainerRow) => {
        const blocking = !trainer.isBlocked;
        const result = await Swal.fire({
            title: `${blocking ? 'Block' : 'Unblock'} ${trainer.name}?`,
            text: blocking ? 'The trainer will be logged out and cannot use the app.' : 'The trainer can log in again.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: confirmColor(),
            cancelButtonColor: '#d33',
            confirmButtonText: blocking ? 'Block' : 'Unblock',
        });
        if (!result.isConfirmed) return;

        try {
            const { data } = await axios.patch(`${BLOCK_API}/${blocking ? 'blockUser' : 'unblockUser'}/${trainer._id}`, {}, { headers: authHeaders() });
            toast.success(data.message || (blocking ? 'Trainer blocked' : 'Trainer unblocked'));
            setViewId(null);
            load();
        } catch (error) {
            toast.error(getApiError(error));
        }
    };

    const tabs: { key: TrainerStatus; label: string }[] = [
        { key: 'pending', label: 'Pending' },
        { key: 'approved', label: 'Approved' },
        { key: 'rejected', label: 'Rejected' },
    ];

    return (
        <>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="grid gap-1">
                    <h2 className="CRM-Page-Title">Gym Trainers</h2>
                    <p className="CRM-Page-Structure">
                        Dashboard / <span className="CRM-Page-Name">Gym Trainers</span>
                    </p>
                </div>

                <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        setPage(1);
                        setSearch(searchInput.trim());
                    }}
                >
                    <div className="relative">
                        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Search name or phone"
                            maxLength={100}
                            className="h-10 w-64 rounded-md border border-gray-300 pl-9 pr-3 text-sm"
                        />
                    </div>
                    <button type="submit" className="h-10 rounded-md bg-yellow px-4 text-sm font-medium">
                        Search
                    </button>
                    {search && (
                        <button
                            type="button"
                            className="text-sm text-gray-600 underline"
                            onClick={() => {
                                setSearchInput('');
                                setSearch('');
                                setPage(1);
                            }}
                        >
                            Clear
                        </button>
                    )}
                </form>
            </div>

            <div className="Managepeople-Div grid gap-3">
                <div className="border-b border-gray-200">
                    <nav className="-mb-px flex space-x-12">
                        {tabs.map((tab) => (
                            <button
                                key={tab.key}
                                onClick={() => {
                                    setActiveTab(tab.key);
                                    setPage(1);
                                }}
                                className={`whitespace-nowrap border-b-2 py-2 px-3 text-md font-medium transition-colors ${
                                    activeTab === tab.key ? 'border-[#F5A524] text-[#F5A524]' : 'border-transparent text-black-500 hover:border-black-500 hover:text-black-700'
                                }`}
                            >
                                <Badge count={counts[tab.key]} style={{ marginTop: '6px', right: '-15px' }}>
                                    {tab.label}
                                </Badge>
                            </button>
                        ))}
                    </nav>
                </div>

                <div className="User-table">
                    <div className="inventory-table table-containers">
                        <div className="rounded-lg table-wrapper">
                            <div className="border-t-8 border-[#113354]"></div>
                            <table className="data-table">
                                <thead>
                                    <tr className="border-b bg-gray-50">
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">S.No</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Trainer</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Phone</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Specializations</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Experience</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Documents</th>
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">{activeTab === 'pending' ? 'Submitted' : 'Reviewed'}</th>
                                        {activeTab === 'rejected' && <th className="px-4 py-3 text-left font-medium text-gray-500">Reason</th>}
                                        <th className="px-4 py-3 text-left font-medium text-gray-500">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading ? (
                                        [...Array(5)].map((_, idx) => (
                                            <tr key={idx} className="border-b">
                                                {[...Array(activeTab === 'rejected' ? 9 : 8)].map((_, i) => (
                                                    <td key={i} className="px-4 py-3">
                                                        <div className="h-5 w-full rounded bg-gray-200" />
                                                    </td>
                                                ))}
                                            </tr>
                                        ))
                                    ) : trainers.length === 0 ? (
                                        <tr>
                                            <td colSpan={9} className="px-4 py-10 text-center text-gray-500">
                                                {search ? 'No trainers match your search.' : `No ${activeTab} trainers.`}
                                            </td>
                                        </tr>
                                    ) : (
                                        trainers.map((t, index) => (
                                            <tr key={t._id} className="border-b hover:shadow-md">
                                                <td className="px-4 py-3">{(page - 1) * PAGE_SIZE + index + 1}</td>
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-3">
                                                        <img src={t.profileImage || t.avatar} alt="" className="h-10 w-10 rounded-full object-cover bg-gray-100" />
                                                        <div>
                                                            <p className="font-medium text-gray-800">{t.name}</p>
                                                            {t.isBlocked && <span className="rounded bg-gray-800 px-1.5 text-[10px] text-white">Blocked</span>}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-gray-700">{t.phone}</td>
                                                <td className="px-4 py-3 text-gray-700">{t.specializations.join(', ') || '---'}</td>
                                                <td className="px-4 py-3 text-gray-700">{t.experienceYears} yrs</td>
                                                <td className="px-4 py-3 text-gray-700">{t.documentsCount}</td>
                                                <td className="px-4 py-3 text-gray-700">{formatDate(activeTab === 'pending' ? t.submittedAt : t.reviewedAt)}</td>
                                                {activeTab === 'rejected' && (
                                                    <td className="px-4 py-3 text-gray-700 max-w-xs truncate" title={t.rejectionReason}>
                                                        {t.rejectionReason || '---'}
                                                    </td>
                                                )}
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            className="flex h-8 w-8 items-center justify-center rounded-full bg-yellow-100 hover:bg-yellow-200 transition"
                                                            title="View details & documents"
                                                            onClick={() => setViewId(t._id)}
                                                        >
                                                            <Eye size={18} className="text-green-600" />
                                                        </button>
                                                        {t.status === 'pending' && canApprove && (
                                                            <>
                                                                <button
                                                                    className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 hover:bg-green-200 transition"
                                                                    title="Approve"
                                                                    onClick={() => approve(t)}
                                                                >
                                                                    <Check size={18} className="text-green-600" />
                                                                </button>
                                                                <button
                                                                    className="flex h-8 w-8 items-center justify-center rounded-full bg-red-100 hover:bg-red-200 transition"
                                                                    title="Reject"
                                                                    onClick={() => reject(t)}
                                                                >
                                                                    <X size={18} className="text-red-600" />
                                                                </button>
                                                            </>
                                                        )}
                                                        {canBlock && (
                                                            <button
                                                                className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 hover:bg-gray-200 transition"
                                                                title={t.isBlocked ? 'Unblock' : 'Block'}
                                                                onClick={() => toggleBlock(t)}
                                                            >
                                                                {t.isBlocked ? <RotateCcw size={16} className="text-gray-700" /> : <Ban size={16} className="text-gray-700" />}
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        <div className="pagination-container mt-4 flex items-center justify-between">
                            <div className="pagination-controls flex gap-2">
                                <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1} className="pagination-button">
                                    ‹ Prev
                                </button>
                                {Array.from({ length: totalPages }, (_, i) => (
                                    <button key={i + 1} onClick={() => setPage(i + 1)} className={`rounded px-3 py-1 ${page === i + 1 ? 'bg-yellow text-black' : 'bg-gray-100'}`}>
                                        {i + 1}
                                    </button>
                                ))}
                                <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages} className="pagination-button">
                                    Next ›
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {viewId && <TrainerDetailPanel trainerId={viewId} onClose={closeDetail} onApprove={approve} onReject={reject} onToggleBlock={toggleBlock} />}
        </>
    );
}
