'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftOutlined,
  CheckCircleOutlined,
  DollarOutlined,
  DownloadOutlined,
  EditOutlined,
  FileTextOutlined,
} from '@ant-design/icons';
import {
  Button, Card, Checkbox, Space, Spin, Tag, message,
} from 'antd';
import { PlainTable as Table } from '@/src/shared/components/DataTable';
import apiClient from '@/src/api/apiClient';
import { usePayrollStore } from '@/src/store/payrollStore';
import { useAuthStore } from '@/src/store/authStore';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import StatusTag from '@/src/shared/components/StatusTag';
import { useLocation, useNavigate, useOutletContext, useParams } from '@/src/shared/routing/routerCompat';
import { getEntityId } from '@/src/utils/entityId';
import { formatAmount, formatMoney } from '@/src/utils/formatCurrency';
import { formatAdminDate } from '@/src/utils/formatDateTime';
import { useCompanyCurrency, useCompanyCountry } from '@/src/hooks/useActiveCompany';
import { defaultEmployerRate } from '@/src/config/markets';
import { ENTERED_BASIS, basisLabel, lineHasSingleRate } from './manualPayrollUtils';
import { agiDueDate } from './lonearterUtils';


export default function PayrollRunPage() {
  const { id } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { hideHeaderActions, showHeaderActions } = useOutletContext();
  const { fetchOne, updateStatus } = usePayrollStore();
  const { t } = useLanguage();
  const currency = useCompanyCurrency();
  const country = useCompanyCountry();
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [people, setPeople] = useState([]);

  const companyId = useAuthStore((st) => st.user?.companyId);

  useEffect(() => {
    if (!companyId) return;
    apiClient.get('/users/my-company').then((res) => setPeople(res.data || [])).catch(() => setPeople([]));
  }, [companyId]);

  useEffect(() => {
    hideHeaderActions();
    return () => showHeaderActions();
  }, [hideHeaderActions, showHeaderActions]);

  const loadRun = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await fetchOne(id);
      setRun(data);
    } catch {
      setRun(null);
    } finally {
      setLoading(false);
    }
  }, [id, fetchOne]);

  useEffect(() => {
    void loadRun();
  }, [loadRun]);

  const goBack = () => navigate(pathname.replace(/\/[^/]+$/, ''));

  const setStatus = async (status) => {
    const updated = await updateStatus(id, status);
    if (updated) setRun(updated);
  };

  const downloadCsv = (filename, rows) => {
    const blob = new Blob(['﻿' + rows.map((r) => r.join(';')).join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    if (!run) return;
    const rows = [['Worker', 'Hours', 'Rate', 'Factor', 'Gross', 'Tax', 'Net']];
    (run.lines || []).forEach((l) => {
      const single = lineHasSingleRate(l);
      rows.push([l.name, l.hours, single ? l.rate : '—', single ? (l.multiplier ?? 1) : '—', l.amount, l.tax ?? 0, l.net ?? 0]);
    });
    rows.push(['Total', run.totalHours, '', '', run.totalGross ?? run.totalAmount, run.totalTax ?? 0, run.totalNet ?? 0]);
    downloadCsv(`payroll_${run.periodFrom}_${run.periodTo}.csv`, rows);
    message.success('Payroll CSV downloaded');
  };

  // Employer-side summary (AGI-style): what to report/pay per worker.
  const exportAgi = () => {
    if (!run) return;
    const rows = [['Worker', 'Gross', 'Preliminary tax', 'Employer contribution']];
    (run.lines || []).forEach((l) => {
      // Lines carry their own age-based fee (backend); older runs use the run rate.
      const employer = typeof l.employerFee === 'number' ? l.employerFee : Math.round((Number(l.amount) || 0) * ((run.employerRate ?? defaultEmployerRate(country)) / 100) * 100) / 100;
      rows.push([l.name, l.amount, l.tax ?? 0, employer]);
    });
    rows.push(['Total', run.totalGross ?? run.totalAmount, run.totalTax ?? 0, run.employerContribution ?? 0]);
    downloadCsv(`agi_${run.periodFrom}_${run.periodTo}.csv`, rows);
    message.success('AGI summary downloaded');
  };

  const downloadPayslip = async (line) => {
    try {
      const res = await apiClient.get(`/payroll/${getEntityId(run)}/payslip/${line.userId}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lonespec_${(line.name || 'worker').replace(/\s+/g, '_')}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      message.error('Failed to download payslip');
    }
  };

  if (loading) {
    return (
      <div className="invoice-create-page">
        <Spin size="large" />
      </div>
    );
  }

  if (!run) {
    return (
      <div className="invoice-create-page">
        <Button icon={<ArrowLeftOutlined />} onClick={goBack}>{t('Back to payroll')}</Button>
      </div>
    );
  }

  // Lines with a tax table or an age-based employer rate make the run-level % wrong.
  const runLines = run.lines || [];
  const flatTax = !runLines.some((l) => l.taxTable != null);
  const flatFee = runLines.every((l) => l.employerRate == null || l.employerRate === run.employerRate);

  // Lön block 1 (mockup «Lönekörning», approved 2026-12-11): per worker the
  // lönebesked figures and its status; a row opens the lönebesked.
  const sumOf = (f) => runLines.reduce((acc, l) => acc + (Number(f(l)) || 0), 0);
  // Lön v2 (mockup v2-1, owner OK 14.12): columns as Fortnox' lönekörning,
  // one plain colour, «Klar» ticked right in the list.
  const payDateOf = run.paidAt ? String(run.paidAt).slice(0, 10) : run.payDate || run.periodTo;
  const empNo = (l) => people.find((u) => String(getEntityId(u)) === String(l.userId))?.payrollEmployeeId || '';
  const statusText = run.status === 'paid' ? t('Paid') : run.status === 'approved' ? t('Approved') : t('Created');
  const setLineReady = async (l, ready) => {
    try {
      const res = await apiClient.patch(`/payroll/${getEntityId(run)}/lines/${l.userId}/status`, { status: ready ? 'ready' : 'draft' });
      setRun(res.data);
    } catch (err) {
      message.error(err.response?.data?.message || t('Could not save'));
    }
  };
  const columns = [
    { title: t('Pay date'), key: 'payDate', width: 120, render: () => formatAdminDate(payDateOf) },
    { title: t('Empl. no.'), key: 'empNo', width: 90, render: (_, l) => empNo(l) },
    { title: t('Name'), dataIndex: 'name', key: 'name', render: (v) => v || '—' },
    {
      title: t('Gross salary'), dataIndex: 'amount', key: 'amount', align: 'right', render: (v) => formatAmount(v),
    },
    {
      title: t('Tax'), dataIndex: 'tax', key: 'tax', align: 'right', render: (v) => (v ? `−${formatAmount(v)}` : formatAmount(0)),
    },
    {
      title: t('Tax-free'), key: 'taxFree', align: 'right', render: (_, l) => formatAmount((Number(l.taxFree) || 0) + (Number(l.netDeductions) || 0)),
    },
    {
      title: t('Amount to pay out'), dataIndex: 'net', key: 'net', align: 'right', render: (v) => <strong>{formatAmount(v)}</strong>,
    },
    {
      title: t('Benefits'), dataIndex: 'benefits', key: 'benefits', align: 'right', render: (v) => formatAmount(v || 0),
    },
    { title: t('Status'), key: 'status', width: 100, render: () => statusText },
    {
      title: t('Ready'),
      key: 'ready',
      width: 70,
      align: 'center',
      render: (_, l) => (
        <span onClick={(e) => e.stopPropagation()} role="presentation">
          <Checkbox
            aria-label={`${t('Ready')}: ${l.name}`}
            checked={run.status !== 'draft' || l.status === 'ready'}
            disabled={run.status !== 'draft'}
            onChange={(e) => setLineReady(l, e.target.checked)}
          />
        </span>
      ),
    },
    {
      title: '',
      key: 'payslip',
      align: 'right',
      render: (_, record) => (
        <Button
          size="small"
          icon={<FileTextOutlined />}
          onClick={(e) => { e.stopPropagation(); downloadPayslip(record); }}
        >
          {t('Payslip')}
        </Button>
      ),
    },
  ];
  const draftCount = runLines.filter((l) => l.status !== 'ready').length;
  const payDate = payDateOf;

  return (
    <div className="invoice-create-page">
      <Space className="invoice-create-page__toolbar" align="center" wrap>
        <Button icon={<ArrowLeftOutlined />} onClick={goBack}>{t('Back to payroll')}</Button>
        {run.status === 'draft' && run.basis === ENTERED_BASIS ? (
          <Button icon={<EditOutlined />} onClick={() => navigate(`${pathname}/edit`)}>{t('Edit')}</Button>
        ) : null}
        {run.status === 'draft' ? (
          <Button icon={<CheckCircleOutlined />} onClick={() => setStatus('approved')}>{t('Approve')}</Button>
        ) : null}
        {run.status !== 'paid' ? (
          <Button type="primary" icon={<DollarOutlined />} onClick={() => setStatus('paid')}>{t('Mark as paid')}</Button>
        ) : null}
        <Button icon={<DownloadOutlined />} onClick={exportCsv}>{t('Export CSV')}</Button>
        <Button icon={<DownloadOutlined />} onClick={exportAgi}>{t('AGI summary')}</Button>
      </Space>

      <Card
        className="invoice-create-page__card"
        title={(
          <Space wrap>
            <span>{`${t('Payroll')} · ${formatAdminDate(run.periodFrom)} – ${formatAdminDate(run.periodTo)}`}</span>
            <StatusTag status={run.status} upper />
            <Tag>{basisLabel(run.basis, t)}</Tag>
          </Space>
        )}
      >
        <Table
          dataSource={(run.lines || []).map((l, i) => ({ ...l, key: l.userId || i }))}
          columns={columns}
          pagination={false}
          scroll={{ x: 1100 }}
          onRow={(l) => ({
            onClick: () => navigate(`${pathname}/lonebesked/${l.userId}`),
            style: { cursor: 'pointer' },
          })}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0}><strong>{t('Total')}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={1} />
              <Table.Summary.Cell index={2}>{`${runLines.length} ${t('employees')}`}</Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="right"><strong>{formatAmount(run.totalGross ?? run.totalAmount)}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="right"><strong>{`−${formatAmount(run.totalTax)}`}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="right"><strong>{formatAmount(sumOf((l) => (Number(l.taxFree) || 0) + (Number(l.netDeductions) || 0)))}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={6} align="right"><strong>{formatAmount(run.totalNet)}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={7} align="right"><strong>{formatAmount(sumOf((l) => l.benefits))}</strong></Table.Summary.Cell>
              <Table.Summary.Cell index={8} />
              <Table.Summary.Cell index={9} />
              <Table.Summary.Cell index={10} />
            </Table.Summary.Row>
          )}
        />

        {/* Owner 07.12: one style per page — the employer summary is the same
            table component as the workers table above (no bordered grid). */}
        <Table
          className="payroll-run__employer"
          style={{ marginTop: 20, maxWidth: 520 }}
          rowKey="key"
          pagination={false}
          showHeader={false}
          columns={[
            { dataIndex: 'label', key: 'label' },
            { dataIndex: 'value', key: 'value', align: 'right' },
          ]}
          dataSource={[
            { key: 'gross', label: t('Gross salary'), value: formatMoney(run.totalGross ?? run.totalAmount, currency) },
            { key: 'tax', label: flatTax ? `${t('Preliminary tax')} (${formatAmount(run.taxRate ?? 30)}%)` : t('Preliminary tax'), value: `-${formatMoney(run.totalTax, currency)}` },
            { key: 'net', label: t('Net paid to workers'), value: formatMoney(run.totalNet, currency) },
            { key: 'employer', label: flatFee ? `${t('Employer contribution')} (${formatAmount(run.employerRate ?? defaultEmployerRate(country))}%)` : t('Employer contribution'), value: formatMoney(run.employerContribution, currency) },
            { key: 'total', label: <strong>{t('Total employer cost')}</strong>, value: <strong>{formatMoney(run.totalEmployerCost, currency)}</strong> },
          ]}
        />
        {/* Mockup «Lönekörning»: what goes to Skatteverket for the pay month. */}
        <h3 className="payroll-run__skv-title">{t('To Skatteverket')}</h3>
        <Table
          className="payroll-run__employer"
          style={{ maxWidth: 520 }}
          rowKey="key"
          pagination={false}
          showHeader={false}
          columns={[
            { dataIndex: 'label', key: 'label' },
            { dataIndex: 'value', key: 'value', align: 'right' },
          ]}
          dataSource={[
            { key: 'tax', label: t('Tax withheld'), value: formatMoney(run.totalTax, currency) },
            { key: 'fee', label: t('Employer contributions'), value: formatMoney(run.employerContribution, currency) },
            {
              key: 'due',
              label: <strong>{`${t('To pay by')} ${formatAdminDate(agiDueDate(payDate))}`}</strong>,
              value: <strong>{formatMoney((Number(run.totalTax) || 0) + (Number(run.employerContribution) || 0), currency)}</strong>,
            },
          ]}
        />
        {run.status === 'draft' && draftCount ? (
          <p style={{ marginTop: 10, fontSize: 13, color: 'var(--muted, #64748b)' }}>
            {t('{n} payslips are still drafts.').replace('{n}', String(draftCount))}
          </p>
        ) : null}
        {flatTax && (
          <p style={{ marginTop: 10, fontSize: 12, color: 'var(--muted, #64748b)' }}>
            {t('Preliminary tax is a simplified flat rate — verify against Skatteverket’s table.')}
          </p>
        )}
      </Card>
    </div>
  );
}
