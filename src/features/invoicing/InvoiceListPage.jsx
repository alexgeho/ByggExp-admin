import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircleOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FileTextOutlined,
  MailOutlined,
  RollbackOutlined,
} from '@ant-design/icons';
import { Modal } from 'antd';
import AdminModal from '@/src/shared/components/AdminModal';
import AdminTable from '@/src/shared/components/AdminTable';
import AdminTableActions, { getActionsColumnProps } from '@/src/shared/components/AdminTableActions';
import StatusPills from '@/src/shared/components/StatusPills';
import StatusTag from '@/src/shared/components/StatusTag';
import EmailDeliveryMark from '@/src/shared/components/EmailDeliveryMark';
import { byDate, byNumber, byText } from '@/src/shared/tableSorters';
import { DOC_COLUMN_WIDTH, docAmountColumnProps } from '@/src/shared/documentListColumns';
import { statusLabel } from '@/src/shared/statusRegistry';
import SieExportButton from '@/src/features/invoicing/components/SieExportButton';
import { useCompanyCountry, useCompanyCurrency } from '@/src/hooks/useActiveCompany';
import { isSieAvailable, documentCurrency } from '@/src/config/markets';
import useAddButton from '@/src/shared/hooks/useAddButton';
import useBulkDelete from '@/src/shared/hooks/useBulkDelete';
import { useAuthStore } from '@/src/store/authStore';
import { useNavigate } from '@/src/shared/routing/routerCompat';
import { useLanguage } from '@/src/i18n/LanguageProvider';
import { downloadInvoicePdf } from '@/src/features/invoicing/invoicePdf';
import { useInvoiceStore } from '@/src/store/invoiceStore';
import { getEntityId } from '@/src/utils/entityId';
import { formatMoney } from '@/src/utils/formatCurrency';
import { formatAdminDate } from '@/src/utils/formatDateTime';
import { appMessage } from '@/src/utils/appMessage';
import { formatApiError } from '@/src/utils/formError';
import { fetchFortnoxStatus, sendInvoiceToFortnox } from '@/src/features/fortnox/fortnoxApi';
import { AmountInput } from '@/src/ui-kit';

const STATUS_OPTIONS = [
  { value: 'draft', label: 'Draft' },
  { value: 'sent', label: 'Sent' },
  { value: 'paid', label: 'Paid' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'cancelled', label: 'Cancelled' },
];


const todayStr = () => new Date().toISOString().slice(0, 10);

// A "sent" invoice whose due date has passed reads as overdue immediately in the
// UI; the backend cron persists the same flip within the hour. dueDate is a
// plain YYYY-MM-DD string, so the string comparison is a valid date check.
const effectiveStatus = (invoice) => {
  const status = String(invoice?.status || 'draft').toLowerCase();
  if (status === 'sent' && invoice?.dueDate && invoice.dueDate < todayStr()) {
    return 'overdue';
  }
  return status;
};

export default function InvoiceListPage() {
  const {
    invoices, loading, fetchAllAccessible, remove, copy, updateStatus, createCreditNote, sendByEmail,
  } = useInvoiceStore();
  const emptySendModal = { open: false, invoice: null, email: '', message: '', sending: false };
  const [sendModal, setSendModal] = useState(emptySendModal);
  const { t, lang } = useLanguage();
  const country = useCompanyCountry();
  const currency = useCompanyCurrency();
  const navigate = useNavigate();
  const userRole = useAuthStore((s) => s.user?.role);
  const canDelete = ['superadmin', 'companyAdmin'].includes(userRole);
  const bulkDelete = useBulkDelete(remove, fetchAllAccessible);
  const [statusFilter, setStatusFilter] = useState('all');
  // Crediting a booked invoice: null = closed; otherwise the invoice being
  // credited. Amount optional — empty credits the whole invoice.
  const [creditTarget, setCreditTarget] = useState(null);
  const [creditAmount, setCreditAmount] = useState(null);

  useEffect(() => {
    fetchAllAccessible();
  }, [fetchAllAccessible]);

  const [fortnoxConnected, setFortnoxConnected] = useState(false);
  useEffect(() => {
    fetchFortnoxStatus().then((s) => setFortnoxConnected(Boolean(s?.connected)));
  }, []);

  const sendToFortnox = useCallback(async (invoice) => {
    try {
      const res = await sendInvoiceToFortnox(getEntityId(invoice));
      appMessage.success(`${t('Sent to Fortnox')} #${res.fortnoxDocumentNumber}`);
    } catch (err) {
      appMessage.error(formatApiError(err, t('Could not send to Fortnox')));
    }
    fetchAllAccessible();
  }, [fetchAllAccessible, t]);

  useAddButton(() => { useInvoiceStore.getState().clearDraftPrefill(); navigate('new'); }, 'Add invoice');

  const statusFilterOptions = useMemo(() => {
    const countByStatus = invoices.reduce((accumulator, invoice) => {
      const status = effectiveStatus(invoice);
      accumulator[status] = (accumulator[status] || 0) + 1;
      return accumulator;
    }, {});

    return [
      { value: 'all', label: t('All'), count: invoices.length },
      { value: 'draft', label: t('Drafts'), count: countByStatus.draft || 0 },
      { value: 'sent', label: t('Sent'), count: countByStatus.sent || 0 },
      { value: 'overdue', label: t('Overdue'), count: countByStatus.overdue || 0 },
      { value: 'paid', label: t('Paid'), count: countByStatus.paid || 0 },
    ];
  }, [invoices, t]);

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') {
      return invoices;
    }

    return invoices.filter((invoice) => effectiveStatus(invoice) === statusFilter);
  }, [invoices, statusFilter]);

  const downloadPdf = (invoice) => downloadInvoicePdf(invoice);

  const columns = useMemo(() => [
    {
      title: t('No.'),
      dataIndex: 'invoiceNumber',
      key: 'invoiceNumber',
      width: DOC_COLUMN_WIDTH.number,
      sorter: (a, b) => Number(a.invoiceNumber || 0) - Number(b.invoiceNumber || 0),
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
      title: t('Due'),
      dataIndex: 'dueDate',
      key: 'dueDate',
      width: DOC_COLUMN_WIDTH.date,
      sorter: byDate('dueDate'),
      render: formatAdminDate,
    },
    {
      // Norway pays with KID, Sweden with OCR.
      title: country === 'NO' ? 'KID' : t('OCR'),
      dataIndex: country === 'NO' ? 'kid' : 'ocr',
      key: 'ocr',
      width: DOC_COLUMN_WIDTH.text,
      sorter: byText(country === 'NO' ? 'kid' : 'ocr'),
      render: (value) => value || '-',
    },
    {
      title: t('Total'),
      dataIndex: 'total',
      key: 'total',
      ...docAmountColumnProps,
      sorter: byNumber('total'),
      render: (value, record) => formatMoney(value, documentCurrency(record, country, currency)),
    },
    {
      title: t('Status'),
      dataIndex: 'status',
      key: 'status',
      width: DOC_COLUMN_WIDTH.status,
      sorter: byText(effectiveStatus),
      render: (_value, record) => {
        const status = effectiveStatus(record);
        return (
          <span style={{ whiteSpace: 'nowrap' }}>
            <StatusTag status={status} upper />
            <EmailDeliveryMark record={record} />
          </span>
        );
      },
    },
    {
      ...getActionsColumnProps(),
      key: 'actions',
      render: (_, record) => (
        <AdminTableActions
          items={[
            // A sent/paid invoice is a booked record — only drafts can be edited.
            String(record?.status || 'draft') === 'draft' && {
              key: 'edit',
              label: t('Edit'),
              icon: <EditOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => navigate(`${getEntityId(record)}/edit`),
            },
            {
              key: 'download',
              label: t('Download'),
              icon: <DownloadOutlined />,
              onClick: () => downloadPdf(record),
            },
            {
              key: 'send',
              label: t('Send by email'),
              icon: <MailOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => setSendModal({
                open: true,
                invoice: record,
                email: record.email || record.clientEmail || '',
                // Outgoing business communication is always Swedish (the invoice
                // email body itself is hardcoded Swedish), independent of the
                // admin's UI language. The admin can still edit it in the modal.
                message: 'Tack för förtroendet! Vänligen betala fakturan senast förfallodatum. Hör gärna av dig vid frågor.',
                sending: false,
              }),
            },
            // Booked invoices go to Fortnox once; afterwards the item shows its
            // Fortnox number.
            fortnoxConnected && !['draft', 'cancelled'].includes(String(record?.status || 'draft')) && (
              record?.fortnoxDocumentNumber
                ? {
                  key: 'fortnox',
                  label: `Fortnox #${record.fortnoxDocumentNumber}`,
                  icon: <CloudUploadOutlined />,
                  disabled: true,
                }
                : {
                  key: 'fortnox',
                  label: t('Send to Fortnox'),
                  icon: <CloudUploadOutlined />,
                  roles: ['superadmin', 'companyAdmin'],
                  onClick: () => sendToFortnox(record),
                }
            ),
            {
              key: 'copy',
              label: t('Copy'),
              icon: <CopyOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => copy(getEntityId(record)),
            },
            !['paid', 'cancelled'].includes(effectiveStatus(record)) && {
              key: 'mark-paid',
              label: t('Mark as paid'),
              icon: <CheckCircleOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => updateStatus(getEntityId(record), 'paid'),
            },
            // Correct a booked invoice with a credit note instead of editing it.
            !['draft', 'cancelled'].includes(String(record?.status || 'draft')) && !record?.creditOfNumber && {
              key: 'credit',
              label: t('Create credit note'),
              icon: <RollbackOutlined />,
              roles: ['superadmin', 'companyAdmin'],
              onClick: () => { setCreditAmount(null); setCreditTarget(record); },
            },
            {
              key: 'change-status',
              label: t('Change status'),
              roles: ['superadmin', 'companyAdmin'],
              children: STATUS_OPTIONS.map((statusOption) => ({
                key: `status-${statusOption.value}`,
                label: statusLabel(statusOption.value, lang),
                disabled: String(record?.status || 'draft') === statusOption.value,
                onClick: () => updateStatus(getEntityId(record), statusOption.value),
              })),
            },
            // Deleting is only allowed for drafts, to keep the number series gap-free.
            String(record?.status || 'draft') === 'draft' && {
              key: 'delete',
              label: t('Delete'),
              icon: <DeleteOutlined />,
              danger: true,
              roles: ['superadmin', 'companyAdmin'],
              confirmTitle: t('Delete invoice?'),
              confirmOkText: t('Delete'),
              confirmCancelText: t('Cancel'),
              onClick: () => remove(getEntityId(record)),
            },
          ]}
        />
      ),
    },
  ], [copy, navigate, remove, updateStatus, t, lang, fortnoxConnected, sendToFortnox, country, currency]);

  return (
    <>
      <AdminTable
        dataSource={filteredInvoices}
        columns={columns}
        rowKey="_id"
        loading={loading}
        onRowClick={(record) => navigate(`${getEntityId(record)}/edit`)}
        scroll={{ x: 1120 }}
        onBulkDelete={canDelete ? bulkDelete : null}
        statusFilter={(
          <StatusPills
            options={statusFilterOptions}
            value={statusFilter}
            onChange={setStatusFilter}
          />
        )}
        emptyState={{
          icon: <FileTextOutlined />,
          title: t('No invoices yet'),
          description: t('Invoice your finished work — create one directly, or turn a won offer into an invoice.'),
          actionLabel: t('Create your first invoice'),
          onAction: () => { useInvoiceStore.getState().clearDraftPrefill(); navigate('new'); },
        }}
      />
      {isSieAvailable(country) ? <SieExportButton /> : null}


      <AdminModal
        title={sendModal.invoice ? `${t('Send invoice by email')} #${sendModal.invoice.invoiceNumber}` : t('Send invoice by email')}
        open={sendModal.open}
        onCancel={() => setSendModal(emptySendModal)}
        saveText={t('Send')}
        confirmLoading={sendModal.sending}
        savingText={t('Sending…')}
        busyHint={t('Sending the invoice — it takes a few seconds. Please wait and do not close the window.')}
        onSave={async () => {
          setSendModal((s) => ({ ...s, sending: true }));
          try {
            await sendByEmail(getEntityId(sendModal.invoice), {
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
            {t('The invoice is attached as a PDF. Subject and greeting are added automatically.')}
          </p>
        </div>
      </AdminModal>

      <Modal
        title={t('Create credit note')}
        open={Boolean(creditTarget)}
        onCancel={() => setCreditTarget(null)}
        okText={t('Create credit note')}
        cancelText={t('Cancel')}
        onOk={async () => {
          const target = creditTarget;
          setCreditTarget(null);
          const note = await createCreditNote(getEntityId(target), creditAmount ?? undefined);
          if (note) navigate(`${getEntityId(note)}/edit`);
        }}
        destroyOnHidden
      >
        <p>
          {t('Leave the amount empty to credit the whole invoice, or enter the amount excluding VAT to credit part of it.')}
        </p>
        <AmountInput
          style={{ width: '100%' }}
          value={creditAmount}
          onChange={setCreditAmount}
          min={0}
          max={Math.abs(Number(creditTarget?.subtotal) || 0) || undefined}
          placeholder={t('Amount excl. VAT')}
          decimalSeparator=","
        />
      </Modal>
    </>
  );
}
