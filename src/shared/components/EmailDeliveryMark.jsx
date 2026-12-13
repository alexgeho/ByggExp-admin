'use client';

import { CheckCircleFilled, ExclamationCircleFilled } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { useT } from '@/src/i18n/LanguageProvider';

export const isEmailFailed = (record) => record?.emailDelivery?.status === 'failed';

// Red mark next to the status of an offer / invoice whose e-mail did not reach
// the customer (Brevo bounce, owner 12.12). Hover: address and reason.
// showDelivered (worker invites, owner 13.12): a green mark once the mail has
// arrived. Only delivered / not delivered — never opens or clicks.
export default function EmailDeliveryMark({ record, showDelivered = false }) {
  const t = useT();
  if (showDelivered && record?.emailDelivery?.status === 'delivered') {
    return (
      <Tooltip title={`${t('Email delivered')}: ${record.emailDelivery.to}`}>
        <CheckCircleFilled
          className="email-delivery-mark"
          aria-label={t('Email delivered')}
          style={{ color: '#16a34a', fontSize: 16, marginLeft: 8, verticalAlign: 'middle', cursor: 'help' }}
        />
      </Tooltip>
    );
  }
  if (!isEmailFailed(record)) return null;
  const { to, reason } = record.emailDelivery;
  return (
    <Tooltip title={`${t('Email not delivered')}: ${to}${reason ? ` — ${reason}` : ''}`}>
      <ExclamationCircleFilled
        className="email-delivery-mark"
        aria-label={t('Email not delivered')}
        style={{ color: '#dc2626', fontSize: 16, marginLeft: 8, verticalAlign: 'middle', cursor: 'help' }}
      />
    </Tooltip>
  );
}
