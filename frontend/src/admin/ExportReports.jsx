import { useCallback, useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Download, FileSpreadsheet, Search } from 'lucide-react';
import { adminApi, publicApi } from '../services/api';
import SelectField from '../components/SelectField';
import { formatIstDate, formatIstTime } from '../utils/dateFormat';

export default function ExportReports() {
  const { addToast } = useOutletContext();
  const [domains, setDomains] = useState([]);
  const [selections, setSelections] = useState([]);
  const [filterDomainId, setFilterDomainId] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [domainsRes, selectionsRes] = await Promise.all([
        publicApi.getDomains(),
        adminApi.getSelections({
          domainId: filterDomainId,
          search: searchQuery
        })
      ]);
      setDomains(domainsRes.domains || []);
      setSelections(selectionsRes.selections || []);
    } catch (err) {
      addToast('error', err.message || 'Failed to load report preview.');
    } finally {
      setIsLoading(false);
    }
  }, [addToast, filterDomainId, searchQuery]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const exportUrl = adminApi.getExportUrl({
    domainId: filterDomainId,
    search: searchQuery
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Export Reports</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Generate formula-safe CSV reports of student project selections with IST timestamps.
          </p>
        </div>

        <a
          href={exportUrl}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-navy-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800 sm:self-auto"
        >
          <Download className="h-4 w-4" />
          Download CSV Report
        </a>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-navy-700" />
            <h3 className="text-base font-bold text-slate-900">Report Filters</h3>
          </div>
          {(filterDomainId !== 'ALL' || searchQuery.trim()) && (
            <button
              type="button"
              onClick={() => {
                setFilterDomainId('ALL');
                setSearchQuery('');
              }}
              className="text-xs font-semibold text-navy-700 hover:underline"
            >
              Reset Filters
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="export-domain"
              className="mb-1.5 block text-sm font-semibold text-slate-700"
            >
              Filter by Domain
            </label>
            <SelectField
              id="export-domain"
              value={filterDomainId}
              onChange={(e) => setFilterDomainId(e.target.value)}
            >
              <option value="ALL">All Domains</option>
              {domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>
          </div>

          <div>
            <label
              htmlFor="export-search"
              className="mb-1.5 block text-sm font-semibold text-slate-700"
            >
              Filter by Student, Roll Number, or Project
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="export-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student name, roll number, project ID, or title..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:border-navy-600 focus:outline-none focus:ring-2 focus:ring-navy-100"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-base font-bold text-slate-900">
            CSV Export Preview ({selections.length} records)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">S.No</th>
                <th className="px-4 py-3">Student Name</th>
                <th className="px-4 py-3">Roll Number</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Project ID</th>
                <th className="px-4 py-3">Project Title</th>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3">Date (IST)</th>
                <th className="px-4 py-3">Time (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                    Loading report preview...
                  </td>
                </tr>
              ) : selections.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-5 py-8 text-center text-slate-500">
                    No selection records match the selected filters.
                  </td>
                </tr>
              ) : (
                selections.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-500">{idx + 1}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                      {item.selected_by}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap font-medium">
                      {item.selected_roll_number || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {item.selected_department || '—'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-navy-700 whitespace-nowrap">
                      {item.project_code}
                    </td>
                    <td className="px-4 py-3 text-slate-800">{item.title}</td>
                    <td className="px-4 py-3 text-slate-600">{item.domain_name}</td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {formatIstDate(item.selected_at)}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                      {formatIstTime(item.selected_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
