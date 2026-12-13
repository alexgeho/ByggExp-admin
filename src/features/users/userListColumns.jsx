import { Avatar, Tag } from 'antd';
import { roleLabel } from '@/src/config/roles';
import { DeleteOutlined, EditOutlined, EyeOutlined, FileTextOutlined, MailOutlined } from '@ant-design/icons';
import AdminTableActions, { getActionsColumnProps } from '@/src/shared/components/AdminTableActions';
import LiveStatusCell from '@/src/shared/components/LiveStatusCell';
import { summarizeCertificates, getCertificateStatusMeta } from '@/src/features/users/certificates/certificateStatus';
import { resolveUrl } from '@/src/features/users/userListUtils';
import EmailDeliveryMark from '@/src/shared/components/EmailDeliveryMark';

// Column definitions for the employees table. Live shift data, the company map
// and the row actions come from the page.
export function buildUserColumns({ t, navigate, workerShiftMap, companies, subcontractors = [], onEdit, onResendInvite, onContract, onDelete, currentUserId }) {
  const firmName = (id) => subcontractors.find((firm) => String(firm._id) === String(id))?.name;
  return [
    {
      title: t('Name'),
      dataIndex: 'name',
      key: 'name',
      render: (text, record) => {
        const avatarUrl = resolveUrl(record.avatarUrl);
        const displayName = text || record.email || 'User';

        return (
          <span className="admin-table-user">
            <Avatar size={39} src={avatarUrl} className="admin-table-user__avatar">
              {displayName.charAt(0).toUpperCase()}
            </Avatar>
            <a className="admin-table-user__name" onClick={() => navigate(record._id)}>
              {displayName}
            </a>
          </span>
        );
      },
    },
    {
      title: t('Work type'),
      dataIndex: 'profession',
      key: 'profession',
      render: (profession) => (profession ? <Tag>{profession}</Tag> : '-'),
    },
    {
      title: t('Status'),
      key: 'live',
      width: 220,
      ellipsis: false,
      render: (_, record) => (
        <LiveStatusCell
          user={record}
          workerShiftInfo={workerShiftMap[record._id]}
        />
      ),
    },
    {
      title: t('Email'),
      dataIndex: 'email',
      key: 'email',
      width: 320,
      ellipsis: true,
      // Invite delivered (green) / not delivered (red) while the person has
      // not signed in yet (owner 13.12).
      render: (email, record) => (
        <>
          {email}
          <EmailDeliveryMark record={record} showDelivered={record.accountStatus === 'waiting_for_approval'} />
        </>
      ),
    },
    {
      title: t('Role'),
      dataIndex: 'role',
      key: 'role',
      render: (role) => roleLabel(role, t),
    },
    {
      title: t('Phone'),
      key: 'phone',
      render: (_, user) => {
        if (!user.phoneAreaCode || !user.phoneNumber) return '-';
        return `+${user.phoneAreaCode} ${user.phoneNumber}`;
      },
    },
    {
      title: t('Company'),
      key: 'company',
      render: (_, record) => {
        // A subcontractor's worker shows the firm it comes from.
        const firm = record.subcontractorId ? firmName(record.subcontractorId) : '';
        if (firm) return `${firm} · ${t('UE')}`;
        const company = companies[record.companyId];
        return company?.name || '-';
      },
    },
    {
      title: t('Certificates'),
      key: 'certificates',
      render: (_, record) => {
        const summary = summarizeCertificates(record.certificates || []);
        if (!summary.total) {
          return <span style={{ color: 'var(--admin-text-muted, #999)' }}>—</span>;
        }
        if (summary.counts.expired || summary.counts.expiring) {
          const worst = summary.counts.expired ? 'expired' : 'expiring';
          const meta = getCertificateStatusMeta(worst);
          const count = summary.counts.expired || summary.counts.expiring;
          return (
            <Tag color={meta.color}>
              {count} {summary.counts.expired ? t('expired') : t('expiring soon')}
            </Tag>
          );
        }
        return <Tag color="green">{summary.total} {t('valid')}</Tag>;
      },
    },
    {
      ...getActionsColumnProps(),
      key: 'actions',
      render: (_, record) => {
        // Never offer "Delete" on your own row — you can't delete your own
        // account (it would lock you out). Backend enforces this too.
        const isSelf = currentUserId != null && String(record._id) === String(currentUserId);
        return (
          <AdminTableActions
            items={[
              {
                key: 'view',
                label: t('View'),
                icon: <EyeOutlined />,
                onClick: () => navigate(record._id),
              },
              {
                key: 'edit',
                label: t('Edit'),
                icon: <EditOutlined />,
                roles: ['superadmin', 'companyAdmin', 'subcontractor'],
                onClick: () => onEdit(record),
              },
              {
                key: 'resend-invite',
                label: t('Resend invite'),
                icon: <MailOutlined />,
                roles: ['superadmin', 'companyAdmin', 'projectAdmin', 'subcontractor'],
                onClick: () => onResendInvite(record._id),
              },
              ...(record.role === 'worker' && onContract ? [{
                key: 'contract',
                label: t('Employment contract'),
                icon: <FileTextOutlined />,
                roles: ['superadmin', 'companyAdmin'],
                onClick: () => onContract(record),
              }] : []),
              ...(isSelf ? [] : [{
                key: 'delete',
                label: t('Delete'),
                icon: <DeleteOutlined />,
                danger: true,
                roles: ['superadmin', 'companyAdmin'],
                confirmTitle: t('Delete user?'),
                confirmOkText: t('Delete'),
                confirmCancelText: t('Cancel'),
                onClick: () => onDelete(record._id),
              }]),
            ]}
          />
        );
      },
    },
  ];
}
