'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Button, Checkbox, DatePicker, Modal, Spin,
} from 'antd';
import dayjs from 'dayjs';
import apiClient from '@/src/api/apiClient';
import DateInput, { DATE_PLACEMENTS } from '@/src/shared/components/DateInput';
import { appMessage } from '@/src/utils/appMessage';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { getEntityId } from '@/src/utils/entityId';
import { formatAmount } from '@/src/utils/formatCurrency';
import { monthRange } from './payrollPeopleUtils';
import { basisHours, basisToItems, defaultPayDate } from './createLonebeskedUtils';

const NOT_EMPLOYEES = ['subcontractor', 'client', 'superAdmin'];

// «Skapa lönebesked» (mockup v2-0, owner OK 14.12), like Fortnox' window:
// löneperiod, utbetalningsdag and the employees to create lönebesked for.
// Their attested hours of the month become rows; employees without hours
// get an empty lönebesked only when «tomma» is ticked.
export default function SkapaLonebeskedModal({
  open, month: initialMonth, onClose, onCreated,
}) {
  const { t } = useLanguage();
  const [month, setMonth] = useState(initialMonth);
  const [payDate, setPayDate] = useState(defaultPayDate(initialMonth));
  const [people, setPeople] = useState([]);
  const [basis, setBasis] = useState(null);
  const [picked, setPicked] = useState([]);
  const [withEmpty, setWithEmpty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setMonth(initialMonth);
    setPayDate(defaultPayDate(initialMonth));
    setWithEmpty(false);
  }, [open, initialMonth]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const [usersRes, basisRes] = await Promise.all([
          apiClient.get('/users/my-company'),
          apiClient.get('/payroll-basis', { params: monthRange(month) }),
        ]);
        if (!alive) return;
        setPeople((usersRes.data || []).filter((u) => !u.erasedAt && !NOT_EMPLOYEES.includes(u.role)));
        setBasis(basisRes.data);
      } catch (err) {
        if (alive) appMessage.error(err.response?.data?.message || t('Failed to load the payroll basis'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [open, month, t]);

  const rows = useMemo(() => {
    const byUser = new Map((basis?.workers || []).map((w) => [String(w.userId), w]));
    return people
      .map((u) => {
        const w = byUser.get(String(getEntityId(u)));
        return {
          id: String(getEntityId(u)),
          name: u.name,
          no: u.payrollEmployeeId || '',
          hours: basisHours(w),
          items: basisToItems(w),
        };
      })
      .sort((a, b) => String(a.no || 'zzz').localeCompare(String(b.no || 'zzz'), 'sv', { numeric: true })
        || String(a.name).localeCompare(String(b.name), 'sv'));
  }, [people, basis]);

  // Ticked by default: everyone with hours this month.
  useEffect(() => {
    setPicked(rows.filter((r) => r.items.length).map((r) => r.id));
  }, [rows]);

  const chosen = rows.filter((r) => picked.includes(r.id) && (r.items.length || withEmpty));
  const allTicked = rows.length > 0 && picked.length === rows.length;

  const create = async () => {
    setCreating(true);
    try {
      const range = monthRange(month);
      const res = await apiClient.post('/payroll/manual', {
        periodFrom: range.from,
        periodTo: range.to,
        payDate,
        employees: chosen.map((r) => ({ userId: r.id, items: r.items })),
      });
      onCreated(res.data);
    } catch (err) {
      const msg = err.response?.data?.message;
      appMessage.error(Array.isArray(msg) ? msg.join(', ') : msg || t('Could not create the payroll run'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Create payslips')}
      onCancel={onClose}
      width={720}
      destroyOnHidden
      footer={(
        <div className="skapa-lonebesked__footer">
          <Button onClick={onClose}>{t('Cancel')}</Button>
          <Button type="primary" loading={creating} disabled={!chosen.length || !payDate} onClick={create}>
            {t('Create {n} payslips').replace('{n}', String(chosen.length))}
          </Button>
        </div>
      )}
    >
      <div className="skapa-lonebesked">
        <div className="skapa-lonebesked__fields">
          <label>
            <span>{t('Pay period')}</span>
            <DatePicker
              builtinPlacements={DATE_PLACEMENTS}
              picker="month"
              size="large"
              value={month}
              allowClear={false}
              format="MMMM YYYY"
              style={{ width: '100%' }}
              onChange={(v) => {
                if (!v) return;
                const m = v.startOf('month');
                setMonth(m);
                setPayDate(defaultPayDate(m));
              }}
            />
          </label>
          <label>
            <span>{t('Pay date')}</span>
            <DateInput size="large" value={payDate} min={dayjs(month).format('YYYY-MM-DD')} onChange={(e) => setPayDate(e.target.value)} />
          </label>
        </div>

        <div className="skapa-lonebesked__label">
          <span>{t('Employees')}</span>
          <small>{`${chosen.length} ${t('of')} ${rows.length} ${t('chosen')} · ${t('hours come from attested shifts')}`}</small>
        </div>
        <div className="skapa-lonebesked__list">
          {loading ? <Spin /> : (
            <>
              <Checkbox
                className="skapa-lonebesked__row is-all"
                checked={allTicked}
                indeterminate={picked.length > 0 && !allTicked}
                onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])}
              >
                {t('Select all')}
              </Checkbox>
              {rows.map((r) => (
                <Checkbox
                  key={r.id}
                  className="skapa-lonebesked__row"
                  checked={picked.includes(r.id)}
                  onChange={(e) => setPicked(e.target.checked
                    ? [...picked, r.id]
                    : picked.filter((x) => x !== r.id))}
                >
                  <span className="skapa-lonebesked__name">{r.no ? `${r.no} – ${r.name}` : r.name}</span>
                  <span className="skapa-lonebesked__hours">
                    {r.items.length ? `${formatAmount(r.hours)} ${t('h')}` : t('No hours')}
                  </span>
                </Checkbox>
              ))}
            </>
          )}
        </div>

        <Checkbox checked={withEmpty} onChange={(e) => setWithEmpty(e.target.checked)}>
          {t('Also create empty payslips (employees without hours)')}
        </Checkbox>
      </div>
    </Modal>
  );
}
