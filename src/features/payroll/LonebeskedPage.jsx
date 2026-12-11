'use client';

import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import {
  ArrowLeftOutlined, CheckOutlined, CloseOutlined, FileTextOutlined, PlusOutlined,
} from '@ant-design/icons';
import {
  Button, Card, Input, InputNumber, Select, Space, Spin, Tag,
} from 'antd';
import { PlainTable as Table } from '@/src/shared/components/DataTable';
import { Button as UiButton } from '@/src/ui-kit';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { appMessage } from '@/src/utils/appMessage';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { useNavigate, useOutletContext, useParams } from '@/src/shared/routing/routerCompat';
import { getEntityId } from '@/src/utils/entityId';
import { formatAmount } from '@/src/utils/formatCurrency';
import { formatAdminDate } from '@/src/utils/formatDateTime';
import {
  GROUPS, SECTIONS, rowKey, rowsFromLine, rowsPayload, typesAmount,
} from './lonearterUtils';

const SAVE_DELAY = 700;

// Default à-pris of a row (same rule as the backend) so the amount shows while
// typing; the saved figures come back from the server.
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

function rowAmount(r, art, hourlyRate, skv) {
  if (!art) return 0;
  let a;
  if (typesAmount(art) && r.quantity == null) a = Number(r.amount) || 0;
  else {
    const p = r.price != null && r.price !== '' ? Number(r.price) : defaultPrice(art, hourlyRate, skv);
    a = round2((Number(r.quantity) || 0) * (Number(p) || 0));
  }
  return NEG.includes(art.kind) ? -Math.abs(a) : a;
}

// Lönekörning › Lönebesked for one worker (mockup «Lönebesked – Ingus
// Zarins», approved 2026-12-11). Rows are lönearter; every change is saved
// (draft runs) and the summary is the backend's own calculation.
export default function LonebeskedPage() {
  const { id, userId } = useParams();
  const navigate = useNavigate();
  const navRef = useRef(navigate);
  useEffect(() => { navRef.current = navigate; }, [navigate]);
  const { hideHeaderActions, showHeaderActions } = useOutletContext();
  const { t } = useLanguage();
  const companyId = useAuthStore((s) => s.user?.companyId);
  // Load effects read t/navigate through refs: their identity changes when the
  // dictionary loads, which used to cancel the first load (dev check 11.12).
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  const [run, setRun] = useState(null);
  const [lonearter, setLonearter] = useState([]);
  const [person, setPerson] = useState(null);
  const [skv, setSkv] = useState(null);
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState('idle');
  const [picker, setPicker] = useState(null); // null | 'all' | group | code
  const timer = useRef(null);
  const dirty = useRef(false);

  const runUrl = `/company/invoicing/payroll/runs/${id}`;

  useEffect(() => {
    hideHeaderActions();
    return () => showHeaderActions();
  }, [hideHeaderActions, showHeaderActions]);

  useEffect(() => {
    // Wait for the restored session: on a direct load the page mounts before
    // it (dev check 11.12: the list stayed empty on a hard reload).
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
        const year = Number(String(r.periodTo).slice(0, 4));
        const years = ratesRes.data || [];
        setSkv(years.filter((y) => y.year <= year).pop() || years[0] || null);
        setRun(r);
        setLonearter(artsRes.data || []);
        setPerson((usersRes.data || []).find((u) => String(getEntityId(u)) === String(userId)) || null);
        setRows(rowsFromLine(line).filter((x) => !x.auto));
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
  const editable = run?.status === 'draft' && line?.status !== 'ready';
  const hourlyRate = Number(person?.hourlyRate) || 0;

  const save = useCallback(async (next) => {
    setSaving('saving');
    try {
      const res = await apiClient.put(`/payroll/${id}/lines/${userId}`, rowsPayload(next, lonearter));
      dirty.current = false;
      setRun(res.data);
      setSaving('saved');
    } catch (err) {
      const msg = err.response?.data?.message;
      appMessage.error(Array.isArray(msg) ? msg.join(', ') : msg || t('Could not save'));
      setSaving('error');
    }
  }, [id, userId, lonearter, t]);

  const update = (next) => {
    setRows(next);
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(next), SAVE_DELAY);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const patch = (key, change) => update(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key) => update(rows.filter((r) => r.key !== key));
  const add = (code) => {
    const art = byCode.get(code);
    update([...rows, {
      key: rowKey(), code, quantity: typesAmount(art) ? null : 1, price: null, amount: null, label: '', note: '', auto: false,
    }]);
    setPicker(null);
  };

  const setStatus = async (status) => {
    if (dirty.current) {
      clearTimeout(timer.current);
      await save(rows);
    }
    try {
      const res = await apiClient.patch(`/payroll/${id}/lines/${userId}/status`, { status });
      setRun(res.data);
    } catch (err) {
      appMessage.error(err.response?.data?.message || t('Could not save'));
    }
  };

  const preview = async () => {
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

  // Table rows: a header per section, then its rows; the automatic
  // semesterersättning row comes from the saved line.
  const autoRows = (line.items || []).filter((i) => i.auto).map((i) => ({
    key: `auto-${i.code}`, code: i.code, quantity: i.quantity, price: i.price, amount: i.amount, auto: true,
  }));
  const all = [...rows, ...autoRows];
  const tableRows = [];
  for (const s of SECTIONS) {
    const inSection = all.filter((r) => s.kinds.includes(byCode.get(r.code)?.kind));
    if (!inSection.length) continue;
    tableRows.push({ key: `s-${s.key}`, isSection: true, label: s.label });
    tableRows.push(...inSection);
  }

  const COLS = 7;
  const hide = (r) => ({ colSpan: r.isSection ? 0 : 1 });
  const columns = [
    {
      title: t('Pay type'),
      key: 'art',
      width: 250,
      onCell: (r) => ({ colSpan: r.isSection ? COLS : 1, className: r.isSection ? 'lonebesked__section' : undefined }),
      render: (_, r) => {
        if (r.isSection) return r.label;
        const art = byCode.get(r.code);
        return <strong>{`${r.code} ${art?.name || ''}`}</strong>;
      },
    },
    {
      title: t('Basis'),
      key: 'note',
      onCell: hide,
      render: (_, r) => {
        if (r.auto) {
          return <span className="lonebesked__muted">{`${t('Automatic')}: ${formatAmount(r.quantity)} % ${t('of')} ${formatAmount(r.price)}`}</span>;
        }
        return editable ? (
          <Input value={r.note} maxLength={120} placeholder={t('Note')} onChange={(e) => patch(r.key, { note: e.target.value })} />
        ) : (r.note || '');
      },
    },
    {
      title: t('Qty'),
      key: 'qty',
      width: 140,
      align: 'right',
      onCell: hide,
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (r.auto) return `${formatAmount(r.quantity)} %`;
        if (typesAmount(art) && r.quantity == null) return '';
        return editable ? (
          <InputNumber
            value={r.quantity}
            decimalSeparator=","
            style={{ width: '100%' }}
            addonAfter={art?.unit}
            onChange={(quantity) => patch(r.key, { quantity })}
          />
        ) : `${formatAmount(r.quantity)} ${art?.unit || ''}`;
      },
    },
    {
      title: t('Unit price'),
      key: 'price',
      width: 130,
      align: 'right',
      onCell: hide,
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (r.auto) return formatAmount(r.price);
        if (typesAmount(art) && r.quantity == null) return '';
        const def = defaultPrice(art, hourlyRate, skv);
        return editable ? (
          <InputNumber
            value={r.price}
            decimalSeparator=","
            placeholder={def != null ? formatAmount(def) : ''}
            style={{ width: '100%' }}
            onChange={(price) => patch(r.key, { price })}
          />
        ) : formatAmount(r.price ?? def);
      },
    },
    {
      title: t('Amount'),
      key: 'amount',
      width: 150,
      align: 'right',
      onCell: hide,
      render: (_, r) => {
        const art = byCode.get(r.code);
        if (r.auto) return formatAmount(r.amount);
        if (typesAmount(art) && r.quantity == null && editable) {
          return (
            <InputNumber
              value={r.amount}
              decimalSeparator=","
              style={{ width: '100%' }}
              onChange={(amount) => patch(r.key, { amount })}
            />
          );
        }
        return formatAmount(rowAmount(r, art, hourlyRate, skv));
      },
    },
    { title: t('Account'), key: 'account', width: 80, onCell: hide, render: (_, r) => byCode.get(r.code)?.account || '' },
    {
      title: '',
      key: 'remove',
      width: 52,
      onCell: hide,
      render: (_, r) => (editable && !r.auto ? (
        <Button type="text" icon={<CloseOutlined />} aria-label={t('Delete')} onClick={() => remove(r.key)} />
      ) : null),
    },
  ];

  // Picker: grouped lönearter, filtered to a group (quick buttons) or all.
  const pickerOptions = GROUPS
    .filter((g) => !picker || picker === 'all' || picker === g.value || byCode.get(picker)?.group === g.value)
    .map((g) => ({
      label: g.label,
      options: lonearter
        .filter((l) => l.active && l.group === g.value && (!byCode.has(picker) || l.code === picker))
        .map((l) => ({ value: l.code, label: `${l.code} ${l.name}` })),
    }))
    .filter((g) => g.options.length);

  const fee = line.employerFee ?? 0;
  const gross = Number(line.amount) || 0;
  const benefits = Number(line.benefits) || 0;
  const extraTax = Number(line.extraTax) || 0;
  const oneTime = Number(line.oneTimeTax) || 0;
  const tableTax = round2((Number(line.tax) || 0) - extraTax - oneTime);
  const vacationArt = lonearter.find((l) => l.priceSource === 'percent' && l.active);
  const sumRow = (label, value, opts = {}) => ({ key: label, label, value, ...opts });

  const summary = [
    sumRow(t('Gross salary'), formatAmount(gross)),
    sumRow(t('Benefits'), formatAmount(benefits)),
    sumRow(t('Taxable'), formatAmount(gross + benefits)),
    sumRow(line.taxTable != null ? `${t('Table tax')} (${line.taxTable}:${line.taxColumn})` : `${t('Preliminary tax')} (${formatAmount(line.taxPercent ?? run.taxRate ?? 30)} %)`, `−${formatAmount(tableTax)}`),
    ...(oneTime ? [sumRow(`${t('One-time tax')} (${formatAmount(line.oneTimeTaxPercent ?? 30)} %)`, `−${formatAmount(oneTime)}`)] : []),
    ...(extraTax ? [sumRow(t('Voluntary tax'), `−${formatAmount(extraTax)}`)] : []),
    sumRow(t('Tax-free allowances'), `+${formatAmount(line.taxFree || 0)}`),
    sumRow(t('Deductions after tax'), formatAmount(line.netDeductions || 0)),
    sumRow(t('Rounding'), formatAmount(line.rounding || 0)),
  ];

  const statusTag = line.status === 'ready'
    ? <Tag color="green">{t('Ready')}</Tag>
    : <Tag>{t('Draft')}</Tag>;
  const info = [
    person?.payrollEmployeeId ? `${t('Empl. no.')} ${person.payrollEmployeeId}` : null,
    hourlyRate ? `${t('Hourly rate')} ${formatAmount(hourlyRate)} kr` : null,
    line.taxTable != null ? `${t('Tax table')} ${line.taxTable}, ${t('column')} ${line.taxColumn}` : null,
    hourlyRate && vacationArt ? `${vacationArt.name} ${formatAmount(vacationArt.priceValue)} %` : null,
  ].filter(Boolean).join(' · ');

  return (
    <div className="invoice-create-page lonebesked">
      <Space className="invoice-create-page__toolbar" align="center" wrap>
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate(runUrl)}>{t('Back to payroll run')}</Button>
        <span className="lonebesked__saved" aria-live="polite">
          {saving === 'saving' ? t('Saving…') : saving === 'saved' ? t('Saved') : ''}
        </span>
        <Button icon={<FileTextOutlined />} onClick={preview}>{t('Preview payslip')}</Button>
        {run.status === 'draft' && line.status === 'ready' ? (
          <Button onClick={() => setStatus('draft')}>{t('Edit')}</Button>
        ) : null}
        {run.status === 'draft' && line.status !== 'ready' ? (
          <UiButton icon={<CheckOutlined />} onClick={() => setStatus('ready')}>{t('Mark ready')}</UiButton>
        ) : null}
      </Space>

      <div className="lonebesked__layout">
        <div className="lonebesked__main">
          <Card
            className="invoice-create-page__card"
            title={(
              <Space wrap>
                <span>{line.name}</span>
                {statusTag}
              </Space>
            )}
          >
            {info ? <p className="lonebesked__info">{info}</p> : null}
            <div className="lonebesked__facts">
              <div><span>{t('Pay period')}</span><strong>{`${formatAdminDate(run.periodFrom)} – ${formatAdminDate(run.periodTo)}`}</strong></div>
              <div><span>{t('Pay date')}</span><strong>{formatAdminDate(run.paidAt || run.periodTo)}</strong></div>
              <div><span>{t('Hours worked')}</span><strong>{formatAmount(line.hours)}</strong></div>
            </div>

            <div className="lonebesked__rows-head">
              <h3>{t('Pay rows')}</h3>
              {editable ? (
                <Space wrap>
                  <Button onClick={() => setPicker('resor')}>{t('Trip / allowance…')}</Button>
                  <Button onClick={() => setPicker('sjuk')}>{t('Sick leave…')}</Button>
                  <Button onClick={() => setPicker('89')}>{t('Expense…')}</Button>
                </Space>
              ) : null}
            </div>

            <Table
              rowKey="key"
              dataSource={tableRows}
              columns={columns}
              pagination={false}
              scroll={{ x: 900 }}
              rowClassName={(r) => (r.isSection ? 'lonebesked__section-row' : '')}
            />

            {editable ? (
              <div className="lonebesked__add">
                {picker ? (
                  <Select
                    autoFocus
                    open
                    showSearch
                    style={{ width: 420 }}
                    placeholder={t('Search pay type')}
                    options={pickerOptions}
                    optionFilterProp="label"
                    onSelect={add}
                    onBlur={() => setPicker(null)}
                  />
                ) : (
                  <Button type="dashed" icon={<PlusOutlined />} onClick={() => setPicker('all')}>{t('Add row')}</Button>
                )}
                <p className="lonebesked__muted">
                  {t('Choose a pay type and enter quantity or amount. Tax, employer fee and vacation pay are counted by the system from the pay type settings.')}
                </p>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="lonebesked__side">
          <Card className="invoice-create-page__card" title={t('Summary')}>
            <Table
              rowKey="key"
              showHeader={false}
              pagination={false}
              columns={[
                { dataIndex: 'label', key: 'label' },
                { dataIndex: 'value', key: 'value', align: 'right' },
              ]}
              dataSource={summary}
            />
            <div className="lonebesked__net">
              <span>{t('To pay out')}</span>
              <strong>{`${formatAmount(line.net, { decimals: false })} kr`}</strong>
            </div>
          </Card>
          <Card className="invoice-create-page__card" title={t('Employer cost')}>
            <Table
              rowKey="key"
              showHeader={false}
              pagination={false}
              columns={[
                { dataIndex: 'label', key: 'label' },
                { dataIndex: 'value', key: 'value', align: 'right' },
              ]}
              dataSource={[
                sumRow(`${t('Employer contribution')} ${formatAmount(line.employerRate ?? run.employerRate)} %`, formatAmount(fee)),
                sumRow(<strong>{t('Total salary cost')}</strong>, <strong>{formatAmount(gross + (Number(line.taxFree) || 0) + fee)}</strong>),
              ]}
            />
          </Card>
          <Card className="invoice-create-page__card" title={t('Goes to AGI (individual return)')}>
            <Table
              rowKey="key"
              showHeader={false}
              pagination={false}
              columns={[
                { dataIndex: 'label', key: 'label' },
                { dataIndex: 'value', key: 'value', align: 'right' },
              ]}
              dataSource={[
                sumRow('011 Kontant ersättning', formatAmount(gross)),
                ...(benefits - (line.benefitsCar || 0) ? [sumRow('012 Övriga förmåner', formatAmount(benefits - (line.benefitsCar || 0)))] : []),
                ...(line.benefitsCar ? [sumRow('013 Bilförmån', formatAmount(line.benefitsCar))] : []),
                sumRow('001 Avdragen skatt', formatAmount(line.tax)),
                sumRow('050 Bilersättning', line.agi050 ? '☑' : '☐'),
                sumRow('051 Traktamente', line.agi051 ? '☑' : '☐'),
              ]}
            />
            <p className="lonebesked__muted">{t('Tax-free allowance and mileage are reported only with a cross, not with an amount.')}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
