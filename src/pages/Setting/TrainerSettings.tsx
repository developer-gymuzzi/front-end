import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import Cookies from 'js-cookie';
import { toast } from 'react-toastify';
import { RotateCcw, Save } from 'lucide-react';
import { getApiError } from '../../utils/apiError';

/* ================= TYPES ================= */

type TrainerSettingsApi = {
    welcomeCoins: number;
    referrerCoins: number;
    refereeCoins: number;
    paymentCoins: number;
    redeemEnabled: boolean;
    coinsPerRupee: number;
    minRedeemCoins: number;
    commissionPercentage: number;
    requestAcceptSeconds: number;
    maxGyms: number;
    maxDailyHours: number;
    slotDaysAhead: number;
    bookingDaysAhead: number;
    updatedAt: string | null;
};

type FieldKey = Exclude<keyof TrainerSettingsApi, 'updatedAt' | 'redeemEnabled'>;
type TrainerForm = Record<FieldKey, string> & { redeemEnabled: boolean };

const API = `${import.meta.env.VITE_API_LIVEHOST}/v1/admin/settings/trainer`;

// Same limits as services/trainerSettings.service.js in the backend
const FIELDS: Record<FieldKey, { label: string; min: number; max: number; integer: boolean }> = {
    welcomeCoins: { label: 'Welcome bonus', min: 0, max: 100000, integer: true },
    referrerCoins: { label: 'Referrer reward', min: 0, max: 100000, integer: true },
    refereeCoins: { label: 'New trainer referral reward', min: 0, max: 100000, integer: true },
    paymentCoins: { label: 'Coins per payment received', min: 0, max: 100000, integer: true },
    coinsPerRupee: { label: 'Trainer coins per ₹1', min: 1, max: 1000, integer: true },
    minRedeemCoins: { label: 'Minimum coins to convert', min: 1, max: 1000000, integer: true },
    commissionPercentage: { label: 'Commission', min: 0, max: 100, integer: false },
    requestAcceptSeconds: { label: 'Request accept time', min: 15, max: 600, integer: true },
    maxGyms: { label: 'Gyms per trainer', min: 1, max: 20, integer: true },
    maxDailyHours: { label: 'Working hours per day', min: 1, max: 16, integer: true },
    slotDaysAhead: { label: 'Days ahead for slots', min: 1, max: 90, integer: true },
    bookingDaysAhead: { label: 'Days ahead for bookings', min: 1, max: 30, integer: true },
};

const toForm = (s: TrainerSettingsApi): TrainerForm => ({
    ...(Object.fromEntries((Object.keys(FIELDS) as FieldKey[]).map((k) => [k, String(s[k])])) as Record<FieldKey, string>),
    redeemEnabled: s.redeemEnabled,
});

/* ================= SMALL UI PIECES ================= */

const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
    <div className="bg-white dark:bg-[#1b2e4b] rounded-lg border border-gray-200 dark:border-[#253b5c] p-5">
        <h2 className="text-lg font-semibold text-[#113354] dark:text-white">{title}</h2>
        {hint && <p className="text-sm text-gray-500 mt-1">{hint}</p>}
        <div className="mt-4">{children}</div>
    </div>
);

const NumberField = ({
    label,
    value,
    onChange,
    suffix,
    helper,
    step = 1,
}: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    suffix?: string;
    helper?: string;
    step?: number;
}) => (
    <label className="block">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
        <div className="mt-1 flex items-center border border-gray-300 dark:border-[#253b5c] rounded focus-within:border-[#113354]">
            <input
                type="number"
                min={0}
                step={step}
                inputMode="decimal"
                className="w-full px-3 py-2 bg-transparent outline-none"
                value={value}
                onChange={(e) => onChange(e.target.value)}
            />
            {suffix && <span className="px-3 text-sm text-gray-500 whitespace-nowrap">{suffix}</span>}
        </div>
        {helper && <span className="text-xs text-gray-500 mt-1 block">{helper}</span>}
    </label>
);

/* ================= PAGE ================= */

export default function TrainerSettings() {
    const [form, setForm] = useState<TrainerForm | null>(null);
    const [saved, setSaved] = useState<TrainerForm | null>(null);
    const [updatedAt, setUpdatedAt] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    const load = async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const { data } = await axios.get(API, { headers: { token: Cookies.get('token') } });
            const next = toForm(data.data);
            setForm(next);
            setSaved(next);
            setUpdatedAt(data.data.updatedAt);
        } catch (err) {
            setLoadError(getApiError(err, 'Could not load trainer settings'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        load();
    }, []);

    const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(saved), [form, saved]);

    if (loading) {
        return <div className="p-6 text-gray-500">Loading trainer settings…</div>;
    }

    if (loadError || !form) {
        return (
            <div className="p-6">
                <p className="text-red-600">{loadError}</p>
                <button className="mt-3 px-4 py-2 rounded bg-[#113354] text-white" onClick={load}>
                    Try again
                </button>
            </div>
        );
    }

    const setField = (key: FieldKey) => (value: string) => setForm({ ...form, [key]: value });

    // Mirrors the backend checks so the admin sees the problem before saving
    const buildPayload = (): { payload?: Record<FieldKey, number> & { redeemEnabled: boolean }; error?: string } => {
        const payload = { redeemEnabled: form.redeemEnabled } as Record<FieldKey, number> & { redeemEnabled: boolean };
        for (const [key, { label, min, max, integer }] of Object.entries(FIELDS) as [FieldKey, (typeof FIELDS)[FieldKey]][]) {
            const raw = form[key].trim();
            const n = Number(raw);
            const okNumber =
                raw !== '' &&
                Number.isFinite(n) &&
                n >= min &&
                n <= max &&
                (integer ? Number.isInteger(n) : /^\d+(\.\d{1,2})?$/.test(raw));
            if (!okNumber) {
                return {
                    error: integer
                        ? `${label} must be a whole number between ${min} and ${max}`
                        : `${label} must be a number between ${min} and ${max} (up to 2 decimals)`,
                };
            }
            payload[key] = n;
        }
        return { payload };
    };

    const save = async () => {
        const { payload, error } = buildPayload();
        if (error || !payload) {
            toast.error(error);
            return;
        }
        setSaving(true);
        try {
            const { data } = await axios.put(API, payload, { headers: { token: Cookies.get('token') } });
            const next = toForm(data.data);
            setForm(next);
            setSaved(next);
            setUpdatedAt(data.data.updatedAt);
            toast.success('Trainer settings saved');
        } catch (err) {
            toast.error(getApiError(err, 'Could not save trainer settings'));
        } finally {
            setSaving(false);
        }
    };

    const commission = Number(form.commissionPercentage);
    const rate = Number(form.coinsPerRupee);
    const minCoins = Number(form.minRedeemCoins);
    const minValue = Number.isInteger(rate) && rate > 0 && Number.isFinite(minCoins) ? Math.floor((minCoins * 100) / rate) / 100 : null;
    const example = Number.isFinite(commission) && commission >= 0 && commission <= 100 ? 500 - (500 * commission) / 100 : null;

    return (
        <div className="p-6 bg-gray-50 dark:bg-transparent min-h-screen">
            <div className="flex flex-wrap gap-3 justify-between items-start mb-6">
                <div>
                    <h1 className="text-2xl font-bold text-[#113354] dark:text-white">Trainer Coins & Commission</h1>
                    <p className="text-sm text-gray-500 mt-1">
                        Coins only gym trainers earn, the platform's share of their payments, schedule limits, and how long users' requests stay open.
                        {updatedAt && <> Last saved {new Date(updatedAt).toLocaleString()}.</>}
                    </p>
                </div>
                <div className="flex gap-2">
                    <button
                        className="flex items-center gap-2 px-4 py-2 rounded border border-gray-300 disabled:opacity-50"
                        disabled={!isDirty || saving}
                        onClick={() => setForm(saved)}
                    >
                        <RotateCcw size={16} /> Discard changes
                    </button>
                    <button
                        className="flex items-center gap-2 px-4 py-2 rounded bg-[#113354] text-white disabled:opacity-50"
                        disabled={!isDirty || saving}
                        onClick={save}
                    >
                        <Save size={16} /> {saving ? 'Saving…' : 'Save changes'}
                    </button>
                </div>
            </div>

            <div className="space-y-5 max-w-4xl">
                <Section title="Trainer coins" hint="Set any reward to 0 to turn it off. Changes apply to rewards from now on, never to past ones.">
                    <div className="grid sm:grid-cols-2 gap-4">
                        <NumberField
                            label="Welcome bonus"
                            suffix="coins"
                            value={form.welcomeCoins}
                            onChange={setField('welcomeCoins')}
                            helper="Paid once, when you approve the trainer."
                        />
                        <NumberField
                            label="Coins per payment received"
                            suffix="coins"
                            value={form.paymentCoins}
                            onChange={setField('paymentCoins')}
                            helper="For every user payment the trainer receives."
                        />
                        <NumberField
                            label="Referrer reward"
                            suffix="coins"
                            value={form.referrerCoins}
                            onChange={setField('referrerCoins')}
                            helper="To the trainer whose code was used, when the new trainer is approved."
                        />
                        <NumberField
                            label="New trainer referral reward"
                            suffix="coins"
                            value={form.refereeCoins}
                            onChange={setField('refereeCoins')}
                            helper="To the new trainer who signed up with a code, on approval."
                        />
                    </div>
                </Section>

                <Section
                    title="Convert coins to wallet money"
                    hint="Lets trainers turn their coins into wallet money. Trainer wallet money can be withdrawn to their bank, so this pays out real money. Separate from the user coin value."
                >
                    <label className="flex items-center gap-3 mb-4 cursor-pointer">
                        <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={form.redeemEnabled}
                            onChange={(e) => setForm({ ...form, redeemEnabled: e.target.checked })}
                        />
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Trainers can convert coins</span>
                    </label>
                    <div className="grid sm:grid-cols-2 gap-4">
                        <NumberField
                            label="Trainer coins per ₹1"
                            suffix="coins = ₹1"
                            value={form.coinsPerRupee}
                            onChange={setField('coinsPerRupee')}
                        />
                        <NumberField
                            label="Minimum coins to convert"
                            suffix="coins"
                            value={form.minRedeemCoins}
                            onChange={setField('minRedeemCoins')}
                            helper={minValue !== null ? `Smallest conversion is worth ₹${minValue}.` : undefined}
                        />
                    </div>
                </Section>

                <Section title="Commission" hint="The platform's share of every user payment to a trainer. The trainer gets the rest in their wallet and can withdraw it.">
                    <div className="grid sm:grid-cols-2 gap-4 items-end">
                        <NumberField
                            label="Commission"
                            suffix="%"
                            step={0.5}
                            value={form.commissionPercentage}
                            onChange={setField('commissionPercentage')}
                        />
                        <p className="text-sm text-gray-500 pb-2">
                            {example !== null ? (
                                <>
                                    On a ₹500 session the trainer gets <b>₹{Number.isInteger(example) ? example : example.toFixed(2)}</b>.
                                </>
                            ) : (
                                'Enter a value from 0 to 100.'
                            )}
                        </p>
                    </div>
                </Section>

                <Section
                    title="Schedule limits"
                    hint="Apply to new changes only: a trainer already above a lower limit keeps what they have, but can't add more until they are under it."
                >
                    <div className="grid sm:grid-cols-2 gap-4">
                        <NumberField
                            label="Gyms per trainer"
                            suffix="gyms"
                            value={form.maxGyms}
                            onChange={setField('maxGyms')}
                            helper="How many gyms a trainer can pick (1 to 20)."
                        />
                        <NumberField
                            label="Working hours per day"
                            suffix="hours"
                            value={form.maxDailyHours}
                            onChange={setField('maxDailyHours')}
                            helper="Slots and booked sessions together, across all gyms (1 to 16)."
                        />
                        <NumberField
                            label="Days ahead for slots"
                            suffix="days"
                            value={form.slotDaysAhead}
                            onChange={setField('slotDaysAhead')}
                            helper="How far ahead trainers can add availability (1 to 90)."
                        />
                        <NumberField
                            label="Days ahead for bookings"
                            suffix="days"
                            value={form.bookingDaysAhead}
                            onChange={setField('bookingDaysAhead')}
                            helper="How far ahead users can book a trainer (1 to 30)."
                        />
                    </div>
                </Section>

                <Section title="Training requests" hint="How long a user's request stays open for trainers to accept. The first trainer to accept gets it.">
                    <div className="max-w-xs">
                        <NumberField
                            label="Request accept time"
                            suffix="seconds"
                            value={form.requestAcceptSeconds}
                            onChange={setField('requestAcceptSeconds')}
                            helper="Between 15 and 600 seconds."
                        />
                    </div>
                </Section>
            </div>
        </div>
    );
}
