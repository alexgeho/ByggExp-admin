import { useEffect, useMemo, useState } from 'react';
import { CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined, FileAddOutlined, MailOutlined, TagOutlined } from '@ant-design/icons';
import AdminTable from '@/src/shared/components/AdminTable';
import AdminModal from '@/src/shared/components/AdminModal';
import { downloadOfferPdf } from '@/src/features/offers/offerPdf';
import { offerToInvoicePrefill } from '@/src/features/offers/offerToInvoice';
import { OFFER_STATUSES, offerStatusPayload } from '@/src/features/offers/offerStatus';
import { useInvoiceStore } from '@/src/store/invoiceStore';
import AdminTableActions, { getActionsColumnProps } from '@/src/shared/components/AdminTableActions';
import StatusPills from '@/src/shared/components/StatusPills';
import StatusTag from '@/src/shared/components/StatusTag';
import EmailDeliveryMark from '@/src/shared/components/EmailDeliveryMark';
import { byDate, byNumber, byText } from '@/src/shared/tableSorters';
import { DOC_COLUMN_WIDTH, docAmountColumnProps } from '@/src/shared/documentListColumns';
import useAddButton from '@/src/shared/hooks/useAddButton';
import useAutoOpenCreate from '@/src/shared/hooks/useAutoOpenCreate';
import useBulkDelete from '@/src/shared/hooks/useBulkDelete';
import { useLocation, useNavigate } from '@/src/shared/routing/routerCompat';
import { useOfferStore } from '@/src/store/offerStore';
import { useAuthStore } from '@/src/store/authStore';
import { getEntityId } from '@/src/utils/entityId';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { formatMoney } from '@/src/utils/formatCurrency';
import { useCompanyCountry, useCompanyCurrency } from '@/src/hooks/useActiveCompany';
import { documentCurrency } from '@/src/config/markets';
import { formatAdminDate } from '@/src/utils/formatDateTime';

export default function OfferListPage() {
  const { offers, loading, fetchAllAccessible, remove, copy, sendByEmail, update } = useOfferStore();
  const userRole = useAuthStore((s) => s.user?.role);
  const canDelete = ['superadmin', 'companyAdmin'].includes(userRole);
  const bulkDelete = useBulkDelete(remove);
  const { t } = useLanguage();
  const currency = useCompanyCurrency();
  const country = useCompanyCountry();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const setDraftPrefill = useInvoiceStore((state) => state.setDraftPrefill);
  const [statusFilter, setStatusFilter] = useState('all');
  const emptySendModal = { open: false, offer: null, email: '', message: '', sending: false };
  const [sendModal, setSendModal] = useState(emptySendModal);

  const createInvoiceFromOffer = (offer) => {
    setDraftPrefill(offerToInvoicePrefill(offer, country));
    const base = pathname.split('/invoicing/')[0];
    navigate(`${base}/invoicing/invoices/new`);
  };

  // Status straight from ⋮ (owner 11.12). The API's PUT overwrites every field,
  // so the whole offer goes back with only the status changed.
  const changeStatus = (offer, status) => update(getEntityId(offer), offerStatusPayload(offer, status));

  useEffect(() => {
    fetchAllAccessible();
  }, [fetchAllAccessible]);

  useAddButton(() => navigate('new'), 'Add offer');
  useAutoOpenCreate(() => navigate('new'));

  const statusFilterOptions = useMemo(() => {
    const countByStatus = offers.reduce((accumulator, offer) => {
      const status = String(offer?.status || 'draft').toLowerCase();
      accumulator[status] = (accumulator[status] || 0) + 1;
      return accumulator;
    }, {});

    return [
      { value: 'all', label: t('All'), count: offers.length },
      { value: 'draft', label: t('Drafts'), count: countByStatus.draft || 0 },
      { value: 'sent', label: t('Sent'), count: countByStatus.sent || 0 },
      { value: 'accepted', label: t('Accepted'), count: countByStatus.accepted || 0 },
    ];
  }, [offers, t]);

  const filteredOffers = useMemo(() => {
    if (statusFilter === 'all') {
      return offers;
    }

    return offers.filter((offer) => String(offer?.status || 'draft').toLowerCase() === statusFilter);
  }, [offers, statusFilter]);

  const columns = useMemo(() => [
    {
      title: t('No.'),
      dataIndex: 'offerNumber',
      key: 'offerNumber',
      width: DOC_COLUMN_WIDTH.number,
      sorter: (a, b) => Number(a.offerNumber || 0) - Number(b.offerNumber || 0),
    },
    {
      title: t('Customer'),
      dataIndex: 'companyName',
      key: 'companyName',
      width: DOC_COLUMN_WIDTH.customer,
      sorter: byText('companyName'),
      render: (value) => <span className="admin-link-cell">{value || '-'}</span>,
    },
    {
      title: t('Date'),
      dataIndex: 'date',
      key: 'date',
      width: DOC_COLUMN_WIDTH.date,
      sorter: byDate('date'),
      render: formatAdminDate,
    },
    {
      title: t('Valid until'),
      dataIndex: 'validUntil',
      key: 'validUntil',
      width: DOC_COLUMN_WIDTH.date,
      sorter: byDate('validUntil'),
      render: formatAdminDate,
    },
    {
      title: t('Subtitle'),
      dataIndex: 'subtitle',
      key: 'subtitle',
      width: DOC_COLUMN_WIDTH.text,
      sorter: byText('subtitle'),
      // At most 20 characters, the rest as "…"; the full title on hover (19.11).
      render: (value) => {
        const text = String(value || '').trim();
        if (!text) return '-';
        return text.length > 20 ? <span title={text}>{`${text.slice(0, 20).trimEnd()}…`}</span> : text;
      },
    },
    {
      title: t('Total'),
      key: 'total',
      ...docAmountColumnProps,
      sorter: byNumber('total'),
      render: (_, record) => (
        Number(record?.total) > 0
          ? formatMoney(record.total, documentCurrency(record, country, currency))
          : (record?.priceText || '-')
      ),
    },
    {
      title: t('Status'),
      dataIndex: 'status',
      key: 'status',
      width: DOC_COLUMN_WIDTH.status,
      sorter: byText((record) => record.status || 'draft'),
      render: (value = 'draft', record) => (
        <span style={{ whiteSpace: 'nowrap' }}>
          <StatusTag status={value} upper />
          <EmailDeliveryMark record={record} />
        </span>
      ),
    },
    {
      ...getActionsColumnProps(),
      key: 'actions',
      render: (_, record) => (
        <AdminTableActions
          items={[
            {
              key: 'edit',
              label: t('Edit'),
              icon: <EditOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => navigate(`${getEntityId(record)}/edit`),
            },
            {
              key: 'status',
              label: t('Status'),
              icon: <TagOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              children: OFFER_STATUSES.map((status) => ({
                key: `status-${status}`,
                label: <StatusTag status={status} upper />,
                disabled: String(record.status || 'draft').toLowerCase() === status,
                onClick: () => changeStatus(record, status),
              })),
            },
            {
              key: 'pdf',
              label: t('Download PDF'),
              icon: <DownloadOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => downloadOfferPdf(record),
            },
            {
              key: 'send',
              label: t('Send by email'),
              icon: <MailOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => setSendModal({
                open: true,
                offer: record,
                email: record.email || record.clientEmail || '',
                // Outgoing business communication is always Swedish, independent
                // of the admin's UI language (the offer email body is Swedish too).
                message: 'Tack för din förfrågan! Bifogat finner du vår offert. Hör gärna av dig vid frågor.',
                sending: false,
              }),
            },
            {
              key: 'to-invoice',
              label: t('Create invoice'),
              icon: <FileAddOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => createInvoiceFromOffer(record),
            },
            {
              key: 'copy',
              label: t('Copy'),
              icon: <CopyOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => copy(getEntityId(record)),
            },
            {
              key: 'delete',
              label: t('Delete'),
              icon: <DeleteOutlined />,
              danger: true,
              roles: ['superadmin', 'companyAdmin'],
              confirmTitle: t('Delete offer?'),
              confirmOkText: t('Delete'),
              confirmCancelText: t('Cancel'),
              onClick: () => remove(getEntityId(record)),
            },
          ]}
        />
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [copy, navigate, remove, t, currency, country, update]);

  return (
    <>
      <AdminTable
        dataSource={filteredOffers}
        columns={columns}
        rowKey="_id"
        loading={loading}
        onRowClick={(record) => navigate(`${getEntityId(record)}/edit`)}
        onBulkDelete={canDelete ? bulkDelete : null}
        scroll={{ x: 1120 }}
        statusFilter={(
          <StatusPills
            options={statusFilterOptions}
            value={statusFilter}
            onChange={setStatusFilter}
          />
        )}
        emptyState={{
          icon: <FileAddOutlined />,
          title: t('No offers yet'),
          description: t('Draft an offer, then turn it into an invoice when the job is won.'),
          actionLabel: t('Create your first offer'),
          onAction: () => navigate('new'),
        }}
      />

      <AdminModal
        title={sendModal.offer ? `${t('Send offer by email')} #${sendModal.offer.offerNumber}` : t('Send offer by email')}
        open={sendModal.open}
        onCancel={() => setSendModal(emptySendModal)}
        saveText={t('Send')}
        confirmLoading={sendModal.sending}
        savingText={t('Sending…')}
        busyHint={t('Sending the offer — it takes a few seconds. Please wait and do not close the window.')}
        onSave={async () => {
          setSendModal((s) => ({ ...s, sending: true }));
          try {
            await sendByEmail(getEntityId(sendModal.offer), {
              email: sendModal.email.trim(),
              message: sendModal.message,
            });
            setSendModal(emptySendModal);
          } catch {
            setSendModal((s) => ({ ...s, sending: false }));
          }
        }}
        width={560}
      >
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label style={{ fontSize: 13, color: 'var(--muted, #64748b)', marginTop: 4 }}>{t('Recipient email')}</label>
          <input
            type="email"
            value={sendModal.email}
            placeholder="kund@example.com"
            onChange={(e) => setSendModal((s) => ({ ...s, email: e.target.value }))}
            style={{ width: '100%', padding: '9px 11px', borderRadius: 8, border: '1px solid #cbd5e1', font: 'inherit' }}
          />
          <label style={{ fontSize: 13, color: 'var(--muted, #64748b)', marginTop: 10 }}>{t('Message (optional)')}</label>
          <textarea
            rows={5}
            value={sendModal.message}
            onChange={(e) => setSendModal((s) => ({ ...s, message: e.target.value }))}
            style={{ width: '100%', padding: '9px 11px', borderRadius: 8, border: '1px solid #cbd5e1', font: 'inherit', resize: 'vertical' }}
          />
          <p style={{ margin: '10px 0 0', fontSize: 13, color: '#94a3b8' }}>
            {t('The offer is attached as a PDF. Subject and greeting are added automatically.')}
          </p>
        </div>
      </AdminModal>
    </>
  );
}
