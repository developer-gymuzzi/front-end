import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Cookies from 'js-cookie';
import Swal from 'sweetalert2';
import { toast } from 'react-toastify';
import { EyeOff, Eye, Star } from 'lucide-react';
import { getApiError } from '../../utils/apiError';

// Ratings & reviews inside the trainer side panel (Gym Trainers page).
// Backend: GET /v1/admin/trainers/:id/reviews (hidden ones included),
//          POST /v1/admin/trainers/reviews/:reviewId/hide { reason } | /unhide
// A hidden review is left out of the trainer's average and of every list users and the
// trainer see; it can be shown again.

export type TrainerRating = {
    average: number | null;
    count: number;
    breakdown?: Record<'1' | '2' | '3' | '4' | '5', number>;
};

type AdminReview = {
    _id: string;
    sessionId: string;
    rating: number;
    comment: string;
    createdAt: string;
    reviewer: { _id: string; name: string; phone: string } | null;
    isHidden: boolean;
    hiddenAt: string | null;
    hiddenReason: string;
    hiddenBy: { name: string } | null;
};

const API = `${import.meta.env.VITE_API_LIVEHOST}/v1/admin/trainers`;
const PAGE_SIZE = 10;
const STARS = ['5', '4', '3', '2', '1'] as const;

const authHeaders = () => ({ token: Cookies.get('token') || '' });

const formatDate = (value?: string | null) =>
    value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '---';

const Stars = ({ value, size = 14 }: { value: number; size?: number }) => (
    <span className="inline-flex" aria-label={`${Math.round(value)} out of 5 stars`}>
        {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} size={size} className={i <= Math.round(value) ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'} />
        ))}
    </span>
);

const TrainerReviews = ({
    trainerId,
    rating,
    canManage,
    confirmColor,
    onChanged,
}: {
    trainerId: string;
    /** From the trainer detail (visible reviews only) */
    rating?: TrainerRating;
    canManage: boolean;
    confirmColor: () => string;
    /** Called after hide / unhide so the panel can reload the average */
    onChanged: () => void;
}) => {
    const [reviews, setReviews] = useState<AdminReview[]>([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);

    const fetchPage = useCallback(
        async (nextPage: number) => {
            setLoading(true);
            try {
                const { data } = await axios.get(`${API}/${trainerId}/reviews`, {
                    headers: authHeaders(),
                    params: { page: nextPage, limit: PAGE_SIZE },
                });
                const list: AdminReview[] = data.data.items;
                setReviews((prev) => (nextPage === 1 ? list : [...prev, ...list]));
                setPage(nextPage);
                setHasMore(data.data.hasMore);
                setTotal(data.data.total);
            } catch (error) {
                toast.error(getApiError(error));
            } finally {
                setLoading(false);
            }
        },
        [trainerId]
    );

    useEffect(() => {
        fetchPage(1);
    }, [fetchPage]);

    const changeVisibility = async (review: AdminReview) => {
        const hiding = !review.isHidden;
        const result = await Swal.fire(
            hiding
                ? {
                      title: 'Hide this review?',
                      text: 'It will be removed from the trainer’s rating and no longer shown to users or the trainer.',
                      input: 'textarea',
                      inputLabel: 'Reason (only admins see this)',
                      inputPlaceholder: 'e.g. Abusive language, fake review',
                      inputAttributes: { maxlength: '300' },
                      showCancelButton: true,
                      confirmButtonColor: confirmColor(),
                      cancelButtonColor: '#d33',
                      confirmButtonText: 'Hide review',
                  }
                : {
                      title: 'Show this review again?',
                      text: 'It will count in the trainer’s rating and be visible again.',
                      icon: 'question',
                      showCancelButton: true,
                      confirmButtonColor: confirmColor(),
                      cancelButtonColor: '#d33',
                      confirmButtonText: 'Show review',
                  }
        );
        if (!result.isConfirmed) return;

        setBusyId(review._id);
        try {
            const { data } = await axios.post(
                `${API}/reviews/${review._id}/${hiding ? 'hide' : 'unhide'}`,
                hiding ? { reason: String(result.value || '').trim() } : {},
                { headers: authHeaders() }
            );
            toast.success(data.message);
            setReviews((prev) =>
                prev.map((r) =>
                    r._id === review._id
                        ? {
                              ...r,
                              isHidden: data.data.isHidden,
                              hiddenReason: data.data.hiddenReason || '',
                              hiddenAt: data.data.isHidden ? new Date().toISOString() : null,
                              hiddenBy: data.data.isHidden ? { name: 'you' } : null,
                          }
                        : r
                )
            );
            onChanged();
        } catch (error) {
            toast.error(getApiError(error));
            // Someone else may have changed it: show the real state
            fetchPage(1);
        } finally {
            setBusyId(null);
        }
    };

    const hiddenCount = reviews.filter((r) => r.isHidden).length;

    return (
        <div>
            <h3 className="mb-2 font-semibold text-[#113354] dark:text-white">Ratings & reviews ({total})</h3>

            {rating && rating.count > 0 ? (
                <div className="mb-4 flex items-center gap-5 rounded border border-gray-200 p-3 dark:border-gray-700">
                    <div className="text-center">
                        <p className="text-3xl font-semibold text-[#113354] dark:text-white">{rating.average?.toFixed(1) ?? '-'}</p>
                        <Stars value={rating.average ?? 0} />
                        <p className="text-xs text-gray-500">
                            {rating.count} visible {rating.count === 1 ? 'rating' : 'ratings'}
                        </p>
                    </div>
                    {rating.breakdown && (
                        <div className="grid flex-1 gap-1">
                            {STARS.map((star) => {
                                const n = rating.breakdown?.[star] ?? 0;
                                const pct = rating.count ? (n / rating.count) * 100 : 0;
                                return (
                                    <div key={star} className="flex items-center gap-2 text-xs text-gray-500">
                                        <span className="w-6">{star}★</span>
                                        <div className="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-gray-700">
                                            <div className="h-full bg-yellow-400" style={{ width: `${pct}%` }} />
                                        </div>
                                        <span className="w-6 text-right">{n}</span>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : (
                !loading && total > 0 && <p className="mb-3 text-sm text-gray-500">All reviews are hidden, so this trainer has no rating right now.</p>
            )}

            {hiddenCount > 0 && (
                <p className="mb-2 text-xs text-gray-500">
                    {hiddenCount} hidden {hiddenCount === 1 ? 'review' : 'reviews'} below don’t count in the rating.
                </p>
            )}

            {!loading && reviews.length === 0 ? (
                <p className="text-sm text-gray-500">No reviews yet. Users can rate a trainer after a completed session.</p>
            ) : (
                <ul className="grid gap-3">
                    {reviews.map((r) => (
                        <li
                            key={r._id}
                            className={`rounded border p-3 text-sm ${
                                r.isHidden ? 'border-dashed border-gray-300 bg-gray-50 opacity-80 dark:bg-gray-800' : 'border-gray-200 dark:border-gray-700'
                            }`}
                        >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                    <Stars value={r.rating} />
                                    <p className="mt-1 font-medium">
                                        {r.reviewer?.name || 'Deleted user'}
                                        {r.reviewer?.phone && <span className="font-normal text-gray-500"> · +91 {r.reviewer.phone}</span>}
                                    </p>
                                    <p className="text-xs text-gray-500">{formatDate(r.createdAt)}</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    {r.isHidden && <span className="rounded bg-gray-700 px-2 py-0.5 text-xs font-medium text-white">Hidden</span>}
                                    {canManage && (
                                        <button
                                            className="inline-flex items-center gap-1 rounded border border-gray-400 px-2 py-1 text-xs hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-700"
                                            disabled={busyId === r._id}
                                            onClick={() => changeVisibility(r)}
                                        >
                                            {r.isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
                                            {r.isHidden ? 'Show' : 'Hide'}
                                        </button>
                                    )}
                                </div>
                            </div>
                            {r.comment ? (
                                <p className="mt-2 whitespace-pre-line text-gray-700 dark:text-gray-300">{r.comment}</p>
                            ) : (
                                <p className="mt-2 text-xs italic text-gray-400">No comment</p>
                            )}
                            {r.isHidden && (
                                <p className="mt-2 text-xs text-gray-500">
                                    Hidden {formatDate(r.hiddenAt)}
                                    {r.hiddenBy ? ` by ${r.hiddenBy.name}` : ''}
                                    {r.hiddenReason ? `: ${r.hiddenReason}` : ''}
                                </p>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            {loading && <div className="mt-3 h-16 animate-pulse rounded bg-gray-200" />}
            {hasMore && !loading && (
                <button className="mt-3 w-full rounded border border-gray-300 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700" onClick={() => fetchPage(page + 1)}>
                    Load more reviews
                </button>
            )}
        </div>
    );
};

export default TrainerReviews;
