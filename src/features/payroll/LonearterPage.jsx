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
  GROUPS, groupCounts, groupedRows, kindLabel, priceText, taxLabel, yesNo,
} from './lonearterUtils';

// Lön › Inställningar › Lönearter (mockup «Lönearter», approved 2026-12-11):
// every löneart grouped, with how it counts. A row opens the löneart.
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
  const [group, setGroup] = useState('all');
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

  const counts = useMemo(() => groupCounts(lonearter), [lonearter]);
  const rows = useMemo(() => groupedRows(lonearter, { group, search }), [lonearter, group, search]);

  const span = (r, n) => ({ colSpan: r.isGroup ? n : 1 });
  const hide = (r) => ({ colSpan: r.isGroup ? 0 : 1 });
  const COLS = 10;

  const columns = [
    {
      title: t('No.'),
      key: 'code',
      width: 80,
      onCell: (r) => ({ ...span(r, COLS), className: r.isGroup ? 'lonearter__group' : undefined }),
      render: (_, r) => (r.isGroup ? r.label : r.code),
    },
    {
      title: t('Name'), key: 'name', width: 290, ellipsis: false, onCell: hide,
      render: (_, r) => (
        <span style={{ color: r.active ? undefined : '#6b7f94' }}>
          {r.name}
          {r.active ? '' : ` (${t('inactive')})`}
        </span>
      ),
    },
    { title: t('Type'), key: 'kind', width: 170, onCell: hide, render: (_, r) => kindLabel(r.kind) },
    {
      title: t('How the amount is counted'), key: 'price', width: 320, ellipsis: false, onCell: hide, render: (_, r) => priceText(r, skv) },
    { title: t('Tax'), key: 'tax', width: 130, ellipsis: false, onCell: hide, render: (_, r) => (r.kind === 'extraTax' ? '—' : taxLabel(r.tax)) },
    { title: t('Empl. fee'), key: 'fee', width: 120, onCell: hide, render: (_, r) => yesNo(r.employerFee) },
    { title: t('Vacation basis'), key: 'vac', width: 150, onCell: hide, render: (_, r) => yesNo(r.vacationBasis) },
    { title: t('Account'), key: 'account', width: 90, onCell: hide, render: (_, r) => r.account || '—' },
    {
      title: 'AGI', key: 'agi', width: 90, onCell: hide,
      render: (_, r) => (r.agi ? `${r.agi}${['050', '051'].includes(r.agi) ? ' ☑' : ''}` : '—'),
    },
    { title: '', key: 'pad', width: 1, onCell: hide, render: () => null },
  ];

  const pills = [
    { value: 'all', label: t('All'), count: lonearter.length },
    ...GROUPS.map((g) => ({ value: g.value, label: g.label, count: counts[g.value] || 0 })),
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
      scroll={{ x: 1500 }}
      searchValue={search}
      onSearchChange={setSearch}
      onRowClick={(r) => { if (!r.isGroup) navigate(r.code); }}
      rowClassName={(r) => (r.isGroup ? 'lonearter__group-row' : '')}
      statusFilter={<StatusPills options={pills} value={group} onChange={setGroup} />}
      toolbarEnd={(
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('new')}>
          {t('New pay type')}
        </Button>
      )}
    />
  );
}
