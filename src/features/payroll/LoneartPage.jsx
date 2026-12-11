'use client';

import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import {
  Button, Card, Input, InputNumber, Popconfirm, Select, Space, Spin, Switch,
} from 'antd';
import { PlainTable as Table } from '@/src/shared/components/DataTable';
import { Button as UiButton } from '@/src/ui-kit';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { appMessage } from '@/src/utils/appMessage';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { useNavigate, useOutletContext, useParams } from '@/src/shared/routing/routerCompat';
import {
  AGI_BOXES, GROUPS, KINDS, PRICE_SOURCES, SKV_KEYS, TAX, UNITS, kindLabel, priceText, skvLabel,
} from './lonearterUtils';

const NEW = {
  code: '', name: '', group: 'lon', kind: 'gross', unit: 'kr', priceSource: 'amount', priceValue: 0,
  skvKey: null, tax: 'table', employerFee: true, vacationBasis: true, account: '7010', agi: '011',
  showOnPayslip: true, active: true, employeeCanRegister: false, builtIn: false,
};

const nf = (n, d = 2) => new Intl.NumberFormat('sv-SE', {
  minimumFractionDigits: d, maximumFractionDigits: d,
}).format(Number(n) || 0);

// What one row of this löneart does to the pay, in words (right column).
function effectLines(l, skv) {
  const out = [];
  if (l.kind === 'taxFree') out.push('läggs till efter skatt');
  else if (l.kind === 'netDeduction') out.push('dras från nettolönen');
  else if (l.kind === 'extraTax') out.push('dras som extra skatt');
  else if (l.kind === 'benefit') out.push('beskattas, inget betalas ut');
  else if (l.kind === 'time') out.push('bara tid, inga pengar');
  else if (l.tax === 'oneTime') out.push('engångsskatt');
  else if (l.tax === 'table') out.push('skatt enligt tabell');
  out.push(l.employerFee ? 'arbetsgivaravgift' : 'ingen arbetsgivaravgift');
  out.push(l.vacationBasis ? 'räknas in i semesterersättningen' : 'räknas inte in i semesterersättningen');
  const agi = l.agi ? (['050', '051'].includes(l.agi) ? `, kryss i AGI ruta ${l.agi}` : `, AGI ruta ${l.agi}`) : '';
  if (l.account || agi) out.push(`bokförs på ${l.account || '—'}${agi}`);
  if (l.priceSource === 'skv' && skv?.[l.skvKey] != null) {
    const p = skv[l.skvKey] * (l.priceValue || 1);
    out.unshift(`5 ${l.unit} × ${nf(p)} = ${nf(5 * p)} kr`);
  }
  return out;
}

// Lönearter › one löneart (mockup «Löneart 811», approved 2026-12-11).
export default function LoneartPage() {
  const { code } = useParams();
  const isNew = code === 'new';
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
  const [form, setForm] = useState(null);
  const [skvYears, setSkvYears] = useState([]);
  const [saving, setSaving] = useState(false);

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
        const [arts, rates] = await Promise.all([
          isNew ? Promise.resolve({ data: [] }) : apiClient.get('/payroll/lonearter'),
          apiClient.get('/payroll/skv-rates'),
        ]);
        if (!alive) return;
        setSkvYears(rates.data || []);
        if (isNew) setForm({ ...NEW });
        else {
          const found = (arts.data || []).find((l) => l.code === code);
          if (!found) navRef.current('/company/invoicing/payroll/lonearter', { replace: true });
          else setForm(found);
        }
      } catch (err) {
        appMessage.error(err.response?.data?.message || tRef.current('Failed to load pay types'));
      }
    })();
    return () => { alive = false; };
  }, [code, isNew, companyId]);

  const skv = useMemo(() => {
    const now = new Date().getFullYear();
    return skvYears.find((y) => y.year === now) || skvYears[skvYears.length - 1] || null;
  }, [skvYears]);

  const back = () => navigate('/company/invoicing/payroll/lonearter');
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = async () => {
    setSaving(true);
    try {
      const { builtIn: _BUILT_IN, ...body } = form;
      if (isNew) await apiClient.post('/payroll/lonearter', body);
      else {
        const { code: _CODE, ...rest } = body;
        await apiClient.put(`/payroll/lonearter/${code}`, rest);
      }
      appMessage.success(t('Saved'));
      back();
    } catch (err) {
      const msg = err.response?.data?.message;
      appMessage.error(Array.isArray(msg) ? msg.join(', ') : msg || t('Could not save'));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    try {
      await apiClient.delete(`/payroll/lonearter/${code}`);
      appMessage.success(form.builtIn ? t('Reset to default') : t('Deleted'));
      back();
    } catch (err) {
      appMessage.error(err.response?.data?.message || t('Could not save'));
    }
  };

  if (!form) {
    return <div className="invoice-create-page"><Spin size="large" /></div>;
  }

  const field = (label, control) => (
    <label className="loneart-form__field">
      <span>{label}</span>
      {control}
    </label>
  );
  const toggle = (label, key) => (
    <div className="loneart-form__toggle">
      <span>{label}</span>
      <Switch checked={!!form[key]} onChange={(v) => set({ [key]: v })} aria-label={label} />
    </div>
  );
  const valueLabel = form.priceSource === 'hourlyRate' || form.priceSource === 'skv'
    ? t('Factor') : form.priceSource === 'percent' ? t('Percent') : t('Price per unit');

  return (
    <div className="invoice-create-page">
      <Space className="invoice-create-page__toolbar" align="center" wrap>
        <Button onClick={back}>{t('Cancel')}</Button>
        {!isNew ? (
          <Popconfirm
            title={form.builtIn ? t('Reset this pay type to the default?') : t('Delete this pay type?')}
            onConfirm={reset}
          >
            <Button>{form.builtIn ? t('Reset to default') : t('Delete')}</Button>
          </Popconfirm>
        ) : null}
        <UiButton loading={saving} disabled={!form.code || !form.name} onClick={save}>{t('Save')}</UiButton>
      </Space>

      <div className="loneart-form">
        <Card className="invoice-create-page__card" title={isNew ? t('New pay type') : `${form.code} ${form.name}`}>
          <div className="loneart-form__grid">
            {field(t('Number'), (
              <Input value={form.code} disabled={!isNew} maxLength={6} onChange={(e) => set({ code: e.target.value.replace(/\D/g, '') })} />
            ))}
            {field(t('Name'), <Input value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />)}
            {field(t('Group'), (
              <Select value={form.group} options={GROUPS} onChange={(group) => set({ group })} />
            ))}
            {field(t('Unit'), (
              <Select value={form.unit} options={UNITS.map((u) => ({ value: u, label: u }))} onChange={(unit) => set({ unit })} />
            ))}
          </div>

          <div className="loneart-form__label">{t('Type of row')}</div>
          <div className="loneart-form__kinds" role="radiogroup" aria-label={t('Type of row')}>
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                role="radio"
                aria-checked={form.kind === k.value}
                className={`loneart-form__kind${form.kind === k.value ? ' is-active' : ''}`}
                onClick={() => set({ kind: k.value })}
              >
                <strong>{k.label}</strong>
                <span>{k.hint}</span>
              </button>
            ))}
          </div>

          <div className="loneart-form__grid">
            {field(t('Unit price from'), (
              <Select value={form.priceSource} options={PRICE_SOURCES} onChange={(priceSource) => set({ priceSource })} />
            ))}
            {form.priceSource === 'skv' ? field(t('Skatteverket amount'), (
              <Select value={form.skvKey} options={SKV_KEYS} onChange={(skvKey) => set({ skvKey })} />
            )) : null}
            {form.priceSource !== 'amount' ? field(valueLabel, (
              <InputNumber value={form.priceValue} decimalSeparator="," style={{ width: '100%' }} onChange={(priceValue) => set({ priceValue: priceValue ?? 0 })} />
            )) : null}
            {field(t('Account'), <Input value={form.account} maxLength={4} onChange={(e) => set({ account: e.target.value.replace(/\D/g, '') })} />)}
            {field(t('Tax'), <Select value={form.tax} options={TAX} onChange={(tax) => set({ tax })} />)}
            {field('AGI', (
              <Select value={form.agi} allowClear options={AGI_BOXES} onChange={(agi) => set({ agi: agi ?? null })} />
            ))}
          </div>

          <div className="loneart-form__toggles">
            {toggle(t('Employer fee'), 'employerFee')}
            {toggle(t('Vacation basis'), 'vacationBasis')}
            {toggle(t('Shown on the payslip'), 'showOnPayslip')}
            {toggle(t('Active'), 'active')}
            {toggle(t('Employee can register in the app'), 'employeeCanRegister')}
          </div>
        </Card>

        <div className="loneart-form__side">
          <Card className="invoice-create-page__card" title={t('How the row affects the pay')}>
            <p className="loneart-form__formula">{priceText(form, skv)}</p>
            <ul className="loneart-form__effects">
              <li>{kindLabel(form.kind)}</li>
              {effectLines(form, skv).map((s) => <li key={s}>{s}</li>)}
            </ul>
          </Card>
          {form.priceSource === 'skv' && skvYears.length ? (
            <Card className="invoice-create-page__card" title={t('Skatteverket amounts, domestic')}>
              <Table
                rowKey="key"
                pagination={false}
                size="small"
                columns={[
                  { title: '', dataIndex: 'label', key: 'label' },
                  ...skvYears.map((y) => ({
                    title: String(y.year), key: String(y.year), align: 'right',
                    render: (_, r) => nf(y[r.key], Number.isInteger(y[r.key]) ? 0 : 2),
                  })),
                ]}
                dataSource={SKV_KEYS.map((k) => ({ key: k.value, label: skvLabel(k.value) }))}
                rowClassName={(r) => (r.key === form.skvKey ? 'loneart-form__skv-row--active' : '')}
              />
              <p className="loneart-form__note">{t('Updated once a year.')}</p>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
