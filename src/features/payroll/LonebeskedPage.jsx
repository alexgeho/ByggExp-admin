'use client';

import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import {
  ArrowLeftOutlined, CloseOutlined, FileTextOutlined, LeftOutlined, RightOutlined,
} from '@ant-design/icons';
import {
  Button, Checkbox, Input, InputNumber, Popconfirm, Select, Space, Spin,
} from 'antd';
import { PlainTable as Table } from '@/src/shared/components/DataTable';
import DateInput from '@/src/shared/components/DateInput';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { useProjectStore } from '@/src/store/projectStore';
import { appMessage } from '@/src/utils/appMessage';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { useNavigate, useOutletContext, useParams } from '@/src/shared/routing/routerCompat';
import { getEntityId } from '@/src/utils/entityId';
import { formatAmount } from '@/src/utils/formatCurrency';
import { formatAdminDate } from '@/src/utils/formatDateTime';
import {
  rowKey, rowsFromLine, rowsPayload, typesAmount,
} from './lonearterUtils';

const PREVIEW_DELAY = 500;

// Default à-pris of a row (same rule as the backend) so Summa shows while
// typing; the totals below come from the backend's preview.
function defaultPrice(art, hourlyRate, skv) {
  if (!art) return null;
  if (art.priceSource === 'hourlyRate') return hourlyRate ? hourlyRate * (art.priceValue || 1) : null;
  if (art.priceSource === 'skv') {
    const v = skv?.[art.skvKey];
    return v == null ? null : v * (art.priceValue || 1);
  }
  if (art.priceSource === 'fixed') return art.priceValue || null;
  return null;
}

const NEG = ['grossDeduction', 'netDeduction', 'extraTax'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function rowAmount(r, art, hourlyRate, skv, saved) {
  if (!art) return 0;
  if (art.priceSource === 'percent') return saved?.amount ?? 0;
  let a;
  if (typesAmount(art) && r.quantity == null) a = Number(r.amount) || 0;
  else {
    const p = r.price != null && r.price !== '' ? Number(r.price) : defaultPrice(art, hourlyRate, skv);
    a = round2((Number(r.quantity) || 0) * (Number(p) || 0));
  }
  return NEG.includes(art.kind) ? -Math.abs(a) : a;
}

// One read-only figure of the totals grid (Fortnox' lönebesked fields).
function Figure({ label, value, strong }) {
  return (
    <div className={`lonebesked-v2__fig${strong ? ' is-strong' : ''}`}>
      <span>{label}</span>
      <output>{value}</output>
    </div>
  );
}

// Lönekörning › Lönebesked for one worker, laid out like Fortnox (mockup
// v2-2, owner OK 14.12): one table of rows, the last row picks a löneart,
// totals as fields below, comment and message, and a bar with Radera ·
// Klar · Avbryt · Spara. Nothing is saved until Spara.
export default function LonebeskedPage() {
  const { id, userId } = useParams();
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  useEffect(() => { navRef.current = navigate; }, [navigate]);
  const { hideHeaderActions, showHeaderActions } = useOutletContext();
  const { t } = useLanguage();
  const companyId = useAuthStore((s) => s.user?.companyId);
  const { projects, fetchByCompany } = useProjectStore();
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  const [run, setRun] = useState(null);
  const [lonearter, setLonearter] = useState([]);
  const [people, setPeople] = useState([]);
  const [skv, setSkv] = useState(null);
  const [rows, setRows] = useState([]);
  const [comment, setComment] = useState('');
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const previewTimer = useRef(null);

  const runUrl = `/company/invoicing/payroll/runs/${id}`;

  useEffect(() => {
    hideHeaderActions();
    return () => showHeaderActions();
  }, [hideHeaderActions, showHeaderActions]);

  useEffect(() => {
    if (companyId && !projects.length) void fetchByCompany(companyId);
  }, [companyId, projects.length, fetchByCompany]);

  useEffect(() => {
    // Wait for the restored session (a direct load mounts before it).
    if (!companyId) return undefined;
    let alive = true;
    (async () => {
      try {
        const [runRes, artsRes, usersRes, ratesRes] = await Promise.all([
          apiClient.get(`/payroll/${id}`),
          apiClient.get('/payroll/lonearter'),
          apiClient.get('/users/my-company'),
          apiClient.get('/payroll/skv-rates'),
        ]);
        if (!alive) return;
        const r = runRes.data;
        const line = (r.lines || []).find((l) => String(l.userId) === String(userId));
        if (!line) {
          navRef.current(runUrl, { replace: true });
          return;
        }
        const year = Number(String(r.payDate || r.periodTo).slice(0, 4));
        const years = ratesRes.data || [];
        setSkv(years.filter((y) => y.year <= year).pop() || years[0] || null);
        setRun(r);
        setLonearter(artsRes.data || []);
        setPeople(usersRes.data || []);
        setRows(rowsFromLine(line).filter((x) => !x.auto));
        setComment(line.comment || '');
        setMessage(line.message || '');
        setDirty(false);
        setPreview(null);
      } catch (err) {
        appMessage.error(err.response?.data?.message || tRef.current('Failed to load payroll run'));
      }
    })();
    return () => { alive = false; };
  }, [id, userId, runUrl, companyId]);

  const line = useMemo(
    () => (run?.lines || []).find((l) => String(l.userId) === String(userId)) || null,
    [run, userId],
  );
  const byCode = useMemo(() => new Map(lonearter.map((l) => [l.code, l])), [lonearter]);
  const person = people.find((u) => String(getEntityId(u)) === String(userId)) || null;
  const editable = run?.status === 'draft' && line?.status !== 'ready';
  const hourlyRate = Number(person?.hourlyRate) || 0;
  const payDate = run?.paidAt || run?.payDate || run?.periodTo;

  // Live totals while editing: the backend's own calculation, not saved.
  const refreshPreview = (next) => {
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(async () => {
      try {
        const res = await apiClient.post('/payroll/lonebesked/preview', {
          userId,
          periodTo: String(payDate).slice(0, 10),
          ...rowsPayload(next, lonearter),
        });
        setPreview(res.data || { amount: 0, tax: 0, net: 0, items: [] });
      } catch {
        // Half-typed rows (no timlön yet …) just keep the last totals.
      }
    }, PREVIEW_DELAY);
  };
  useEffect(() => () => clearTimeout(previewTimer.current), []);

  const update = (next) => {
    setRows(next);
    setDirty(true);
    refreshPreview(next);
  };
  const patch = (key, change) => update(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key) => update(rows.filter((r) => r.key !== key));
  const add = (code) => {
    const art = byCode.get(code);
    const quantity = art?.priceSource === 'percent'
      ? art.priceValue ?? 12
      : typesAmount(art) ? null : 1;
    update([...rows, {
      key: rowKey(), code, quantity, price: null, amount: null, label: '', note: '', fromDate: null, toDate: null, projectId: null,
    }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiClient.put(`/payroll/${id}/lines/${userId}`, {
        ...rowsPayload(rows, lonearter), comment, message,
      });
      setRun(res.data);
      setDirty(false);
      setPreview(null);
      appMessage.success(t('Saved'));
    } catch (err) {
      const msg = err.response?.data?.message;
      appMessage.error(Array.isArray(msg) ? msg.join(', ') : msg || t('Could not save'));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setRows(rowsFromLine(line).filter((x) => !x.auto));
    setComment(line.comment || '');
    setMessage(line.message || '');
    setDirty(false);
    setPreview(null);
  };

  const setReady = async (ready) => {
    try {
      const res = await apiClient.patch(`/payroll/${id}/lines/${userId}/status`, { status: ready ? 'ready' : 'draft' });
      setRun(res.data);
    } catch (err) {
      appMessage.error(err.response?.data?.message || t('Could not save'));
    }
  };

  const removeLine = async () => {
    try {
      await apiClient.delete(`/payroll/${id}/lines/${userId}`);
      navigate(runUrl);
    } catch (err) {
      appMessage.error(err.response?.data?.message || t('Could not delete'));
    }
  };

  const printPreview = async () => {
    try {
      const res = await apiClient.get(`/payroll/${id}/payslip/${userId}`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch {
      appMessage.error(t('Failed to download payslip'));
    }
  };

  if (!run || !line) {
    return <div className="invoice-create-page"><Spin size="large" /></div>;
  }

  // ‹ › between the run's lönebesked, in the run's order.
  const order = (run.lines || []).map((l) => String(l.userId));
  const at = order.indexOf(String(userId));
  const go = (step) => navigate(`${runUrl}/lonebesked/${order[at + step]}`);

  const figures = preview || line;
  const savedItems = (preview?.items || line.items || []);
  const projectOptions = projects.map((p) => ({ value: getEntityId(p), label: p.name }));
  const artOptions = lonearter
    .filter((l) => l.active)
    .map((l) => ({ value: l.code, label: `${l.code} ${l.name}` }));

  const columns = [
    {
      title: t('Pay type'), key: 'code', width: 80,
      render: (_, r) => r.code,
    },
    {
      title: t('Designation'), key: 'name', width: 210,
      render: (_, r) => byCode.get(r.code)?.name || '',
    },
    {
      title: t('From date'), key: 'from', width: 150,
      render: (_, r) => (editable
        ? <DateInput value={r.fromDate || ''} onChange={(e) => patch(r.key, { fromDate: e.target.value || null })} />
        : formatAdminDate(r.fromDate)),
    },
    {
      title: t('To date'), key: 'to', width: 150,
      render: (_, r) => (editable
        ? <DateInput value={r.toDate || ''} min={r.fromDate || undefined} onChange={(e) => patch(r.key, { toDate: e.target.value || null })} />
        : formatAdminDate(r.toDate)),
    },
    {
      title: t('Qty'), key: 'qty', width: 100, align: 'right',
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (typesAmount(art) && r.quantity == null) return '';
        return editable
          ? <InputNumber value={r.quantity} decimalSeparator="," style={{ width: '100%' }} onChange={(quantity) => patch(r.key, { quantity })} />
          : formatAmount(r.quantity);
      },
    },
    {
      title: t('Unit'), key: 'unit', width: 60,
      render: (_, r) => {
        const art = byCode.get(r.code);
        return typesAmount(art) && r.quantity == null ? '' : art?.unit || '';
      },
    },
    {
      title: t('Unit price'), key: 'price', width: 110, align: 'right',
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (art?.priceSource === 'percent') {
          return formatAmount(savedItems.find((i) => i.code === r.code)?.price);
        }
        if (typesAmount(art) && r.quantity == null) return '';
        const def = defaultPrice(art, hourlyRate, skv);
        return editable
          ? <InputNumber value={r.price} decimalSeparator="," placeholder={def != null ? formatAmount(def) : ''} style={{ width: '100%' }} onChange={(price) => patch(r.key, { price })} />
          : formatAmount(r.price ?? def);
      },
    },
    {
      title: t('Sum'), key: 'sum', width: 120, align: 'right',
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (typesAmount(art) && r.quantity == null && editable) {
          return <InputNumber value={r.amount} decimalSeparator="," style={{ width: '100%' }} onChange={(amount) => patch(r.key, { amount })} />;
        }
        return formatAmount(rowAmount(r, art, hourlyRate, skv, savedItems.find((i) => i.code === r.code)));
      },
    },
    {
      title: t('Text line'), key: 'note', width: 160,
      render: (_, r) => (editable
        ? <Input value={r.note} maxLength={120} onChange={(e) => patch(r.key, { note: e.target.value })} />
        : r.note || ''),
    },
    {
      title: t('Project'), key: 'project', width: 160,
      render: (_, r) => (editable ? (
        <Select
          allowClear
          showSearch
          optionFilterProp="label"
          value={r.projectId || undefined}
          placeholder={t('Choose')}
          options={projectOptions}
          style={{ width: '100%' }}
          onChange={(projectId) => patch(r.key, { projectId: projectId || null })}
        />
      ) : projectOptions.find((p) => p.value === r.projectId)?.label || ''),
    },
    { title: t('Account'), key: 'account', width: 70, render: (_, r) => byCode.get(r.code)?.account || '' },
    {
      title: '', key: 'remove', width: 44,
      render: (_, r) => (editable ? (
        <Button type="text" icon={<CloseOutlined />} aria-label={t('Delete')} onClick={() => remove(r.key)} />
      ) : null),
    },
  ];

  const extraTax = Number(figures.extraTax) || 0;
  const oneTime = Number(figures.oneTimeTax) || 0;
  const tableTax = round2((Number(figures.tax) || 0) - extraTax - oneTime);
  const gross = Number(figures.amount) || 0;
  const benefits = Number(figures.benefits) || 0;
  const taxFreeAndNet = round2((Number(figures.taxFree) || 0) + (Number(figures.netDeductions) || 0));
  const money = (v) => formatAmount(v || 0);
  const tableLabel = figures.taxTable != null
    ? `${t('Table tax')} (${figures.taxTable}:${figures.taxColumn})`
    : `${t('Preliminary tax')} (${formatAmount(figures.taxPercent ?? run.taxRate ?? 30)} %)`;

  return (
    <div className="invoice-create-page lonebesked-v2">
      <Space className="invoice-create-page__toolbar" align="center" wrap size={16}>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(runUrl)}>{t('Back to payroll run')}</Button>
        <Button icon={<LeftOutlined />} aria-label={t('Previous employee')} disabled={at <= 0} onClick={() => go(-1)} />
        <Button icon={<RightOutlined />} aria-label={t('Next employee')} disabled={at < 0 || at >= order.length - 1} onClick={() => go(1)} />
        <Button icon={<FileTextOutlined />} onClick={printPreview}>{t('Print preview')}</Button>
      </Space>

      <section className="lonebesked-v2__card">
        <div className="lonebesked-v2__facts">
          <div><span>{t('Employee')}</span><strong>{`${person?.payrollEmployeeId ? `${person.payrollEmployeeId} – ` : ''}${line.name}`}</strong></div>
          <div><span>{t('Pay period')}</span><strong>{`${formatAdminDate(run.periodFrom)} – ${formatAdminDate(run.periodTo)}`}</strong></div>
          <div><span>{t('Pay date')}</span><strong>{formatAdminDate(payDate)}</strong></div>
        </div>

        <Table
          className="lonebesked-v2__table"
          rowKey="key"
          dataSource={rows}
          columns={columns}
          pagination={false}
          scroll={{ x: 1480 }}
          locale={{ emptyText: ' ' }}
        />
        {editable ? (
          <div className="lonebesked-v2__add">
            <Select
              showSearch
              value={null}
              placeholder={t('Choose pay type – type a number or a name, e.g. 811 or «trakt»')}
              options={artOptions}
              optionFilterProp="label"
              onSelect={add}
              style={{ width: 460, maxWidth: '100%' }}
            />
          </div>
        ) : null}
      </section>

      <section className="lonebesked-v2__card lonebesked-v2__totals" aria-live="polite">
        <div className="lonebesked-v2__col">
          <Figure label={t('Working hours')} value={formatAmount(figures.hours)} />
          <Figure label={`${t('Employer contribution')} (${formatAmount(figures.employerRate ?? run.employerRate)} %)`} value={money(figures.employerFee)} />
        </div>
        <div className="lonebesked-v2__col">
          <Figure label={t('Gross salary')} value={money(gross)} />
          <Figure label={t('Benefits')} value={money(benefits)} />
          <Figure label={t('Taxable')} value={money(gross + benefits)} />
        </div>
        <div className="lonebesked-v2__col">
          <Figure label={tableLabel} value={money(-tableTax)} />
          {oneTime ? <Figure label={`${t('One-time tax')} (${formatAmount(figures.oneTimeTaxPercent ?? 30)} %)`} value={money(-oneTime)} /> : null}
          <Figure label={t('Other tax')} value={money(-extraTax)} />
          <Figure label={t('Tax-free expenses / deductions')} value={money(taxFreeAndNet)} />
          {figures.rounding ? <Figure label={t('Rounding')} value={money(figures.rounding)} /> : null}
          <Figure label={t('Amount to pay out')} value={money(figures.net)} strong />
        </div>
      </section>

      <section className="lonebesked-v2__card lonebesked-v2__notes">
        <label>
          <span>{t('Comment (only shown here)')}</span>
          <Input value={comment} maxLength={200} disabled={!editable} onChange={(e) => { setComment(e.target.value); setDirty(true); }} />
        </label>
        <label>
          <span>{t('Personal message (on the payslip)')}</span>
          <Input value={message} maxLength={200} disabled={!editable} onChange={(e) => { setMessage(e.target.value); setDirty(true); }} />
        </label>
      </section>

      <div className="lonebesked-v2__bar">
        {run.status === 'draft' ? (
          <Popconfirm title={t('Remove this payslip from the payroll run?')} okText={t('Erase')} cancelText={t('Cancel')} onConfirm={removeLine}>
            <Button>{t('Erase')}</Button>
          </Popconfirm>
        ) : <span />}
        <Space size={16} wrap>
          {run.status === 'draft' ? (
            <Checkbox checked={line.status === 'ready'} disabled={dirty} onChange={(e) => setReady(e.target.checked)}>
              {t('Ready')}
            </Checkbox>
          ) : null}
          <Button disabled={!dirty} onClick={cancel}>{t('Cancel')}</Button>
          <Button type="primary" disabled={!dirty || !editable} loading={saving} onClick={save}>{t('Save')}</Button>
        </Space>
      </div>
    </div>
  );
}
