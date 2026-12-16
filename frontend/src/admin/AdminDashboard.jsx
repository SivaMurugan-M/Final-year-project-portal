import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Layers, FolderKanban, CheckCircle2, Lock, RefreshCw } from 'lucide-react';
import { adminApi } from '../services/api';
import StatCard from '../components/StatCard';
import StatusBadge from '../components/StatusBadge';
import { formatIstDateTime } from '../utils/dateFormat';

export default function AdminDashboard() {
  const { addToast } = useOutletContext();
  const [data, setData] = useState({
    stats: {
      totalDomains: 0,
      totalProjects: 0,
      availableProjects: 0,
      selectedProjects: 0
    },
    domainBreakdown: [],
    recentSelections: []
  });
  const [isLoading, setIsLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminApi.getDashboard();
      setData(res);
    } catch (err) {
      addToast('error', err.message || 'Failed to load dashboard overview.');
    } finally {
      setIsLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Portal Overview</h2>
          <p className="text-sm text-slate-600">
            Real-time project availability, domain breakdown, and recent student selections.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          disabled={isLoading}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total Domains" value={data.stats.totalDomains} icon={Layers} accent="navy" />
        <StatCard label="Total Projects" value={data.stats.totalProjects} icon={FolderKanban} accent="blue" />
        <StatCard
          label="Available Projects"
          value={data.stats.availableProjects}
          icon={CheckCircle2}
          accent="green"
        />
        <StatCard label="Selected Projects" value={data.stats.selectedProjects} icon={Lock} accent="red" />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Domain-wise Project Counts */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-bold text-slate-900">Domain-wise Project Counts</h3>
            <Link
              to="/admin/domains"
              className="text-xs font-semibold text-navy-700 hover:underline"
            >
              Manage Domains
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Domain</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Available</th>
                  <th className="px-5 py-3 text-right">Selected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.domainBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                      No domains created yet. Add a domain to begin.
                    </td>
                  </tr>
                ) : (
                  data.domainBreakdown.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-900">{row.name}</td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-700">
                        {row.total_projects}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                        {row.available_projects}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-red-700">
                        {row.selected_projects}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Student Selections */}
        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h3 className="text-base font-bold text-slate-900">Recent Student Selections</h3>
            <Link
              to="/admin/selections"
              className="text-xs font-semibold text-navy-700 hover:underline"
            >
              View All Selections
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Selected At (IST)</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentSelections.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-slate-500">
                      No student selections recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.recentSelections.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{item.selected_by}</p>
                        {(item.selected_roll_number || item.selected_department) && (
                          <p className="text-xs text-slate-500">
                            {[item.selected_roll_number, item.selected_department]
                              .filter(Boolean)
                              .join(' • ')}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{item.project_code}</p>
                        <p className="text-xs text-slate-500 line-clamp-1">{item.title}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatIstDateTime(item.selected_at)}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={item.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
