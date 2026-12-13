'use client';

import { useEffect, useMemo, useState } from 'react';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { daysUntilDue } from '@/src/features/purchases/paymentDue';
import { missingRecurringInvoices } from '@/src/features/purchases/recurringSuppliers';
import { getReminderLeadDays } from '@/src/features/planning/reminderPrefs';

const isTaskDone = (task) => ['done', 'completed', 'closed'].includes(
  String(task?.status || '').toLowerCase(),
);
const isInvoiceOpen = (invoice) => !['paid', 'cancelled', 'draft'].includes(
  String(invoice?.status || '').toLowerCase(),
);
const dueMs = (value) => {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
};

// Derives the header bell notifications from live data: overdue task deadlines
// (for everyone), plus overdue supplier invoices to pay and overdue customer
// invoices to collect (owner only). No backend persistence — it always
// reflects the current state.
export function useNotifications() {
  const user = useAuthStore((state) => state.user);
  const [tasks, setTasks] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [supplier, setSupplier] = useState([]);
  const [offers, setOffers] = useState([]);
  const [people, setPeople] = useState([]);
  const [now] = useState(() => Date.now());

  const isOwner = user?.role === 'companyAdmin';
  // Who sends offers / invoices sees when one did not reach the customer.
  const seesDelivery = ['companyAdmin', 'projectAdmin', 'superadmin'].includes(user?.role);
  const leadDays = getReminderLeadDays();

  useEffect(() => {
    if (!user) return undefined;
    let active = true;

    apiClient.get('/tasks')
      .then((res) => { if (active) setTasks(Array.isArray(res.data) ? res.data : []); })
      .catch(() => { if (active) setTasks([]); });

    if (isOwner) {
      apiClient.get('/invoices')
        .then((res) => { if (active) setInvoices(Array.isArray(res.data) ? res.data : []); })
        .catch(() => { if (active) setInvoices([]); });
      apiClient.get('/supplier-invoices')
        .then((res) => { if (active) setSupplier(Array.isArray(res.data) ? res.data : []); })
        .catch(() => { if (active) setSupplier([]); });
    }

    if (seesDelivery) {
      apiClient.get('/offers')
        .then((res) => { if (active) setOffers(Array.isArray(res.data) ? res.data : []); })
        .catch(() => { if (active) setOffers([]); });
      apiClient.get('/users')
        .then((res) => { if (active) setPeople(Array.isArray(res.data) ? res.data : []); })
        .catch(() => { if (active) setPeople([]); });
      if (!isOwner) {
        apiClient.get('/invoices')
          .then((res) => { if (active) setInvoices(Array.isArray(res.data) ? res.data : []); })
          .catch(() => { if (active) setInvoices([]); });
      }
    }

    return () => { active = false; };
  }, [user, isOwner, seesDelivery]);

  return useMemo(() => {
    const list = [];

    tasks.forEach((task) => {
      if (isTaskDone(task)) return;
      const due = dueMs(task.dueDate);
      if (!due || due >= now) return;
      list.push({
        id: `task-${task._id || task.id}`,
        type: 'task',
        title: 'Overdue task',
        text: task.taskTitle || task.title || 'Task',
        dueDate: task.dueDate,
        sortTime: due,
      });
    });

    if (isOwner) {
      supplier.forEach((invoice) => {
        if (String(invoice.status || '') === 'paid') return;
        const due = dueMs(invoice.dueDate);
        if (!due) return;
        const days = daysUntilDue(invoice.dueDate, now);
        // Overdue, or approaching within the configured lead time.
        if (due >= now && (days == null || days > leadDays)) return;
        list.push({
          id: `sup-${invoice._id || invoice.id}`,
          type: 'supplier',
          title: due < now ? 'Overdue purchase invoice' : 'Purchase invoice due soon',
          text: invoice.supplierName || '—',
          dueDate: invoice.dueDate,
          amount: invoice.total,
          sortTime: due,
        });
      });

      missingRecurringInvoices(supplier, now).forEach((m) => {
        list.push({
          id: `missing-${m.key}-${m.expectedDate}`,
          type: 'supplier',
          title: 'Expected invoice not received',
          text: m.supplierName,
          dueDate: m.expectedDate,
          sortTime: dueMs(m.expectedDate) || 0,
        });
      });

      invoices.forEach((invoice) => {
        if (!isInvoiceOpen(invoice)) return;
        const due = dueMs(invoice.dueDate);
        const days = daysUntilDue(invoice.dueDate, now);
        const overdue = String(invoice.status || '') === 'overdue' || (due && due < now);
        const dueSoon = due && due >= now && days != null && days <= leadDays;
        if (!overdue && !dueSoon) return;
        list.push({
          id: `inv-${invoice._id || invoice.id}`,
          type: 'invoice',
          title: overdue ? 'Overdue invoice' : 'Invoice due soon',
          text: invoice.invoiceNumber ? `#${invoice.invoiceNumber}` : '—',
          dueDate: invoice.dueDate,
          amount: invoice.roundedTotal ?? invoice.total,
          sortTime: due || 0,
        });
      });
    }

    // E-mail with an offer / invoice / reminder / worker invite bounced
    // (owner 12.12, invites 13.12). Gone
    // again once it is sent anew.
    if (seesDelivery) {
      const failed = (doc, type, label) => {
        const d = doc?.emailDelivery;
        if (d?.status !== 'failed') return;
        list.push({
          id: `mail-${type}-${doc._id || doc.id}`,
          type,
          title: 'Email not delivered',
          text: `${label} → ${d.to}${d.reason ? ` · ${d.reason}` : ''}`,
          dueDate: d.updatedAt || d.sentAt,
          sortTime: -1,
        });
      };
      offers.forEach((offer) => failed(offer, 'offer', `Offert ${offer.offerNumber ?? ''}`.trim()));
      invoices.forEach((invoice) => failed(
        invoice,
        'invoice',
        `${invoice.emailDelivery?.kind === 'reminder' ? 'Påminnelse, faktura' : 'Faktura'} ${invoice.invoiceNumber ?? ''}`.trim(),
      ));
      people.forEach((person) => failed(person, 'invite', `Inbjudan, ${person.name || person.email || ''}`.trim()));
    }

    return list.sort((a, b) => a.sortTime - b.sortTime);
  }, [tasks, invoices, supplier, offers, people, now, isOwner, seesDelivery, leadDays]);
}
