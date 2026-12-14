'use client';

import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import { PlusOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import AdminTable from '@/src/shared/components/AdminTable';
import StatusPills from '@/src/shared/components/StatusPills';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { appMessage } from '@/src/utils/appMessage';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { useNavigate } from '@/src/shared/routing/routerCompat';
import {
  kindLabel, priceText, taxLabel, yesNo,
} from './lonearterUtils';

// Lön › Inställningar › Lönearter (mockup «Lönearter», approved 2026-12-11):
// every löneart in one list, with how it counts. A row opens the löneart.
export default function LonearterPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const companyId = useAuthStore((s) => s.user?.companyId);
  // Load effects read t/navigate through refs: their identity changes when the
  // dictionary loads, which used to cancel the first load (dev check 11.12).
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  const [lonearter, setLonearter] = useState([]);
  const [skv, setSkv] = useState(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    // Wait for the restored session: on a direct load the page mounts before
    // it (dev check 11.12: the list stayed empty on a hard reload).
    if (!companyId) return undefined;
    let alive = true;
    (async () => {
      try {
        const [arts, rates] = await Promise.all([
          apiClient.get('/payroll/lonearter'),
          apiClient.get('/payroll/skv-rates'),
        ]);
        if (!alive) return;
        setLonearter(arts.data || []);
        const years = rates.data || [];
        const now = new Date().getFullYear();
        setSkv(years.find((y) => y.year === now) || years[years.length - 1] || null);
      } catch (err) {
        appMessage.error(err.response?.data?.message || tRef.current('Failed to load pay types'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [companyId]);

  // Lön v2 (mockup v2-4, owner OK 14.12): one flat list sorted by number,
  // like Fortnox — no groups, no colours.
  const q = search.trim().toLowerCase();
  const rows = useMemo(() => lonearter
    .filter((l) => (status === 'active' ? l.active : status === 'inactive' ? !l.active : true))
    .filter((l) => !q || l.code.includes(q) || String(l.name || '').toLowerCase().includes(q))
    .map((l) => ({ ...l, key: l.code }))
    .sort((a, b) => a.code.localeCompare(b.code)), [lonearter, status, q]);

  const columns = [
    { title: t('Pay type'), key: 'code', width: 120, render: (_, r) => r.code },
    {
      title: t('Designation'), key: 'name', width: 290, ellipsis: false,
      render: (_, r) => `${r.name}${r.active ? '' : ` (${t('inactive')})`}`,
    },
    { title: t('Pay type kind'), key: 'kind', width: 170, render: (_, r) => kindLabel(r.kind) },
    { title: t('Unit'), key: 'unit', width: 100, render: (_, r) => r.unit || '' },
    {
      title: t('Formula'), key: 'price', width: 320, ellipsis: false, render: (_, r) => priceText(r, skv),
    },
    {
      title: t('Preliminary tax'), key: 'tax', width: 160, ellipsis: false,
      render: (_, r) => (r.kind === 'extraTax' ? t('Withheld as tax') : taxLabel(r.tax)),
    },
    { title: t('Empl. fee'), key: 'fee', width: 120, render: (_, r) => yesNo(r.employerFee) },
    { title: t('Account'), key: 'account', width: 90, render: (_, r) => r.account || '—' },
  ];

  const pills = [
    { value: 'all', label: t('All'), count: lonearter.length },
    { value: 'active', label: t('Active'), count: lonearter.filter((l) => l.active).length },
    { value: 'inactive', label: t('Inactive'), count: lonearter.filter((l) => !l.active).length },
  ];

  return (
    <AdminTable
      className="lonearter-table"
      dataSource={rows}
      columns={columns}
      rowKey="key"
      rowSelection={false}
      loading={loading}
      pagination={false}
      scroll={{ x: 1320 }}
      searchValue={search}
      onSearchChange={setSearch}
      onRowClick={(r) => navigate(r.code)}
      statusFilter={<StatusPills options={pills} value={status} onChange={setStatus} />}
      toolbarEnd={(
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('new')}>
          {t('New pay type')}
        </Button>
      )}
    />
  );
}
