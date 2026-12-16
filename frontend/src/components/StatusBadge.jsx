import { Lock, CheckCircle2 } from 'lucide-react';

export default function StatusBadge({ status }) {
  if (status === 'LOCKED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
        <Lock className="h-3.5 w-3.5" />
        Locked
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
      <CheckCircle2 className="h-3.5 w-3.5" />
      Available
    </span>
  );
}
