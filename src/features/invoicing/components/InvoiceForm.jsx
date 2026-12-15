import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Divider, Form, Input, Select, Space, Switch, message } from 'antd';
import { DownloadOutlined, MailOutlined } from '@ant-design/icons';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { useInvoiceStore } from '@/src/store/invoiceStore';
import SendInvoiceModal from '@/src/features/invoicing/components/SendInvoiceModal';
import { getClientDisplayName } from '@/src/features/clients/clientUtils';
import DocumentCustomerFields, { useDocumentCustomer } from '@/src/features/clients/components/DocumentCustomerFields';
import { getEntityId } from '@/src/utils/entityId';
import { useT, useLanguage } from '@/src/i18n/LanguageProvider';
import { formatApiError } from '@/src/utils/formError';
import InvoiceRows from '@/src/features/invoicing/components/InvoiceRows';
import { isRotAvailable, documentCurrency } from '@/src/config/markets';
import { useCompanyCountry, useCompanyCurrency } from '@/src/hooks/useActiveCompany';
import { DEDUCTION_TYPES } from '@/src/features/invoicing/deductionTypes';
import useWizardDraft from '@/src/shared/hooks/useWizardDraft';
import { AmountInput } from '@/src/ui-kit';
import {
  STATUS_OPTIONS, DEFAULT_ITEM, isHourRow, emptyToUndefined, today,
  calculateTotals, formatAmountIn, addDaysToDate, vatRateOptionsFor,
} from '@/src/features/invoicing/components/invoiceFormUtils';
import DateInput from '@/src/shared/components/DateInput';

// The invoice stores postal code and city as one line ("411 36 Göteborg"); the
// customer block edits them as two fields.
const splitPostalLine = (line) => {
  const text = String(line || '').trim();
  const match = /^(\d{3}\s?\d{2}|\d{4})\s+(.+)$/.exec(text);
  return match ? { postalCode: match[1], city: match[2] } : { postalCode: '', city: text };
};
const joinPostalLine = (postalCode, city) => [postalCode, city]
  .map((part) => String(part || '').trim())
  .filter(Boolean)
  .join(' ');

export default function InvoiceForm({ onClose, invoiceToEdit = null, submitLabel = '', prefill = null }) {
  const [form] = Form.useForm();
  const t = useT();
  const { lang } = useLanguage();
  const [clients, setClients] = useState([]);
  const [catalogsLoaded, setCatalogsLoaded] = useState(false);
  const [articles, setArticles] = useState([]);
  const [projects, setProjects] = useState([]);
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [sendInvoice, setSendInvoice] = useState(null);
  const [selectedClientId, setSelectedClientId] = useState(undefined);
  const [loadedCountry, setLoadedCountry] = useState(null);
  const activeCountry = useCompanyCountry();
  const activeCurrency = useCompanyCurrency();
  // A saved invoice keeps the country/currency it was issued in; a new one
  // follows the company.
  const companyCountry = invoiceToEdit?.country || loadedCountry || activeCountry;
  const currency = documentCurrency(invoiceToEdit, companyCountry, activeCurrency);
  const isNo = companyCountry === 'NO';
  const fmt = (value) => formatAmountIn(value, currency);
  const prefillAppliedRef = useRef(false);
  const editClientAppliedRef = useRef(null);
  const createInvoice = useInvoiceStore((state) => state.create);
  const updateInvoice = useInvoiceStore((state) => state.update);
  const user = useAuthStore((state) => state.user);
  const watchedItems = Form.useWatch('items', form);
  const watchedReverseVAT = Form.useWatch('reverseVAT', form);
  const watchedCompanyId = Form.useWatch('companyId', form);
  const watchedRotEnabled = Form.useWatch('rotEnabled', form);
  const watchedRotLabor = Form.useWatch('rotLaborAmount', form);
  const watchedDeductionType = Form.useWatch('deductionType', form);
  const totals = useMemo(
    () => calculateTotals(watchedItems || [], Boolean(watchedReverseVAT)),
    [watchedItems, watchedReverseVAT],
  );

  // Preview of the skattereduktion + öresavrundning (the backend recomputes
  // these authoritatively on save). Rate and cap depend on the deduction type.
  const deduction = DEDUCTION_TYPES[watchedDeductionType] || DEDUCTION_TYPES.rot;
  const settlement = useMemo(() => {
    // Norway: exact amount, no ROT and no öresavrundning (as the backend).
    if (isNo) return { rotDeduction: 0, rounding: 0, roundedTotal: totals.total };
    const rotDeduction = watchedRotEnabled
      ? Math.min(deduction.rate * (Number(watchedRotLabor) || 0), deduction.max)
      : 0;
    const payable = totals.total - rotDeduction;
    const roundedTotal = Math.round(payable);
    return { rotDeduction, rounding: roundedTotal - payable, roundedTotal };
  }, [watchedRotEnabled, watchedRotLabor, totals.total, deduction, isNo]);

  const effectiveCompanyId = watchedCompanyId || user?.companyId;

  // companyId can arrive as a raw id or a populated { _id } object — normalize
  // before comparing, otherwise every client/article gets filtered out and the
  // dropdowns look empty.
  const sameCompany = (value) => {
    const id = value && typeof value === 'object' ? (value._id || value.id) : value;
    return String(id) === String(effectiveCompanyId);
  };

  const filteredClients = useMemo(() => {
    if (!effectiveCompanyId) {
      return clients;
    }

    return clients.filter((client) => sameCompany(client.companyId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, effectiveCompanyId]);

  // The currently-selected client, and whether it's a private person. ROT only
  // applies to private buyers, so the ROT section is hidden for företagskunder.
  const selectedClient = useMemo(
    () => clients.find((c) => getEntityId(c) === selectedClientId),
    [clients, selectedClientId],
  );
  const isPrivateClient = Form.useWatch('clientType', form) === 'private';

  const filteredArticles = useMemo(() => {
    if (!effectiveCompanyId) {
      return articles;
    }

    return articles.filter((article) => sameCompany(article.companyId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articles, effectiveCompanyId]);

  const filteredProjects = useMemo(() => {
    if (!effectiveCompanyId) {
      return projects;
    }

    return projects.filter((project) => {
      const projectCompanyId = project.companyId || project.clientCompanyId;
      return String(projectCompanyId) === String(effectiveCompanyId);
    });
  }, [projects, effectiveCompanyId]);

  useEffect(() => {
    if (invoiceToEdit || !effectiveCompanyId) {
      return;
    }

    const loadCompanyFooter = async () => {
      try {
        const { data: company } = await apiClient.get(`/company/${effectiveCompanyId}`);
        setLoadedCountry(company.country || null);

        form.setFieldsValue({
          companyFooter: {
            name: company.name || '',
            address: company.address || '',
            city: company.city || '',
            phone: company.phone || '',
            email: company.email || '',
            website: company.website || '',
            orgNumber: company.orgNumber || '',
            vatNumber: company.vatNumber || '',
            vatStatus: company.vatStatus || '',
          },
        });
      } catch (err) {
        console.error('Failed to load company footer info:', err);
      }
    };

    loadCompanyFooter();
  }, [effectiveCompanyId, form, invoiceToEdit]);

  useEffect(() => {
    const loadCatalogs = async () => {
      // GET /projects is superadmin-only; company/project admins list their own
      // company's projects via /projects/my.
      const projectsUrl = user?.role === 'superadmin' ? '/projects' : '/projects/my';
      const [clientsRes, articlesRes, projectsRes] = await Promise.allSettled([
        apiClient.get('/clients'),
        apiClient.get('/articles'),
        apiClient.get(projectsUrl),
      ]);

      if (clientsRes.status === 'fulfilled') setClients(clientsRes.value.data || []);
      if (articlesRes.status === 'fulfilled') setArticles(articlesRes.value.data || []);
      if (projectsRes.status === 'fulfilled') setProjects((projectsRes.value.data || []).filter((p) => !p.internal));

      setCatalogsLoaded(true);

      const failed = [clientsRes, articlesRes, projectsRes].find((r) => r.status === 'rejected');
      if (failed) {
        message.warning(formatApiError(failed.reason, t('Some data could not be loaded')));
      }
    };

    loadCatalogs();
  }, [user?.role, t]);

  // Autosave (19.11) only while editing a saved invoice: what is typed comes back
  // after a reload; cleared once saved. A NEW invoice always opens empty (or with
  // what was handed over from an offer, hours, ÄTA) — never leftovers from an
  // earlier unsaved invoice (owner 15.12).
  const draft = useWizardDraft({
    storageKey: `byggexp.draft.invoice.${user?.companyId || 'none'}.${invoiceToEdit ? getEntityId(invoiceToEdit) : 'new'}`,
    form,
    enabled: Boolean(invoiceToEdit),
    autoRestore: false,
  });

  useEffect(() => {
    if (invoiceToEdit) {
      form.setFieldsValue({
        ...invoiceToEdit,
        // The saved "postal code + city" line, as the block's two fields.
        ...splitPostalLine(invoiceToEdit.postalCode),
        clientType: 'company',
        reverseVAT: invoiceToEdit.reverseVAT === 'true',
        items: invoiceToEdit.items?.length ? invoiceToEdit.items : [DEFAULT_ITEM],
        companyFooter: invoiceToEdit.companyFooter || {},
      });
      draft.restore();
      return;
    }

    form.resetFields();
    form.setFieldsValue({
      companyId: user?.companyId,
      clientType: 'company',
      // Default "our reference" to the signed-in user's name — they're the one
      // issuing the invoice (can still be overridden).
      ourReference: user?.name || '',
      date: today(),
      dueDate: today(),
      deliveryDate: today(),
      status: 'draft',
      reverseVAT: false,
      // Keep handed-off lines (e.g. hours) if this reset runs after the prefill.
      items: prefill?.items?.length
        ? prefill.items.map((item) => ({ ...DEFAULT_ITEM, ...item }))
        : [DEFAULT_ITEM],
      projectId: prefill?.projectId,
      orderReference: prefill?.orderReference,
      companyFooter: {},
      // A handed-off customer (offer → invoice) survives a re-run of this
      // reset (e.g. the user record refreshing on a slow laptop, 19.11).
      ...Object.fromEntries(
        Object.entries(prefill?.customer || {}).filter(([, value]) => value !== undefined && value !== ''),
      ),
    });
    // Drop a leftover draft from before 15.12 so it can't come back.
    draft.clear();
  }, [draft, form, invoiceToEdit, user, prefill]);


  // Editing: the invoice stores a customer snapshot (no client id), so find the
  // client by kundnummer, else by the saved name (private customers are saved
  // under their person name). Only the customer type and the link to the client
  // are taken — the saved invoice fields stay as they are.
  useEffect(() => {
    if (!invoiceToEdit || !catalogsLoaded) return;
    // Once per invoice, so a customer picked by hand is never overwritten.
    if (editClientAppliedRef.current === invoiceToEdit) return;
    editClientAppliedRef.current = invoiceToEdit;
    const number = String(invoiceToEdit.customerNumber || '').trim();
    const name = String(invoiceToEdit.companyName || '').trim();
    const match = (number && filteredClients.find((c) => String(c.customerNumber || '').trim() === number))
      || (name && filteredClients.find((c) => getClientDisplayName(c) === name));
    setSelectedClientId(match ? getEntityId(match) : undefined);
    if (match) {
      form.setFieldsValue({
        clientType: match.clientType === 'private' ? 'private' : 'company',
        orgNumber: (match.clientType === 'private' ? match.personalNumber : match.orgNumber) || '',
      });
    }
  }, [invoiceToEdit, catalogsLoaded, filteredClients, form]);

  // What the invoice takes from a register client on top of the customer block
  // (name, type, address and contacts are filled by the block itself): customer
  // number, VAT number, payment terms and due date, reverse VAT, the reference,
  // and the remembered labour article / hourly rate for hours rows.
  const applyClientToInvoice = (client) => {
    if (!client) {
      return;
    }
    setSelectedClientId(getEntityId(client));

    const paymentDays = parseInt(client.paymentTerms, 10) || 20;

    form.setFieldsValue({
      companyId: client.companyId || form.getFieldValue('companyId') || user?.companyId,
      customerNumber: client.customerNumber || '',
      vatNumber: client.vatNumber || '',
      representative: client.contactPerson || `${client.firstName || ''} ${client.lastName || ''}`.trim(),
      paymentTerms: client.paymentTerms || '',
      // Omvänd byggmoms is Swedish only.
      reverseVAT: isNo ? false : Boolean(client.reverseVAT),
      // ROT is only valid for private buyers — clear it for företagskunder.
      rotEnabled: client.clientType === 'private' ? form.getFieldValue('rotEnabled') : false,
      yourReference: client.contactPerson || form.getFieldValue('yourReference') || '',
      dueDate: addDaysToDate(Number.isNaN(paymentDays) ? 20 : paymentDays),
      deliveryDate: today(),
    });

    // Pre-fill the remembered labour article onto any hours row that has none,
    // so repeat invoices to this client already carry the right article.
    if (client.labourArticleNumber) {
      (form.getFieldValue('items') || []).forEach((item, index) => {
        if (isHourRow(item) && !emptyToUndefined(item.articleNumber)) {
          applyArticleToRow(index, client.labourArticleNumber);
        }
      });
    }

    // Pre-fill the client's billed hourly rate (timpris) onto any hours row that
    // still has no price, so labour lines carry the agreed rate automatically.
    const hourlyRate = Number(client.hourlyRate) || 0;
    if (hourlyRate) {
      const items = [...(form.getFieldValue('items') || [])];
      let changed = false;
      items.forEach((item, index) => {
        if (isHourRow(item) && !(Number(item.price) > 0)) {
          items[index] = { ...item, price: hourlyRate };
          changed = true;
        }
      });
      if (changed) form.setFieldsValue({ items });
    }
  };

  // Customer block — the same component and logic as the offer form (owner
  // 18.11): a new customer on the left, an existing one on the right, details
  // below; a hand-typed customer is saved to the register with the invoice.
  const customer = useDocumentCustomer(form, {
    clients: filteredClients,
    onPick: applyClientToInvoice,
    onClear: () => {
      setSelectedClientId(undefined);
      form.setFieldsValue({ customerNumber: '', vatNumber: '', representative: '' });
    },
  });

  // When a row's unit is switched to hours, drop the selected client's billed
  // hourly rate (timpris) into its price — unless a price is already set.
  const handleUnitChange = (rowIndex, unit) => {
    const rate = Number(selectedClient?.hourlyRate) || 0;
    if (!rate || !isHourRow({ unit })) return;
    const items = [...(form.getFieldValue('items') || [])];
    const cur = items[rowIndex] || {};
    if (Number(cur.price) > 0) return;
    items[rowIndex] = { ...cur, price: rate };
    form.setFieldsValue({ items });
  };

  // Selecting a project drops its name into the first line's description (only
  // when empty) and its order reference (littera) into Orderreferens.
  const handleProjectSelect = (projectId) => {
    if (!projectId) return;
    const project = filteredProjects.find((p) => getEntityId(p) === projectId)
      || projects.find((p) => getEntityId(p) === projectId);
    if (!project) return;

    // Carry the project's order reference (littera) over, unless one is typed.
    if (project.littera && !emptyToUndefined(form.getFieldValue('orderReference'))) {
      form.setFieldValue('orderReference', project.littera);
    }

    if (!project.name) return;
    const items = [...(form.getFieldValue('items') || [])];
    if (!items.length) items.push({ ...DEFAULT_ITEM });
    const first = items[0] || {};
    if (!emptyToUndefined(first.description)) {
      items[0] = { ...first, description: project.name };
      form.setFieldsValue({ items });
    }
  };

  // Apply a one-shot prefill (e.g. hours from the Shifts → Hours grid) once the
  // catalogs are available, so the customer/project/lines land on a fresh draft.
  useEffect(() => {
    if (invoiceToEdit || !prefill || prefillAppliedRef.current) return;
    // Wait for the catalogs only to resolve the client; an empty client list
    // must not block the hours from landing on the draft.
    if (prefill.clientId && !catalogsLoaded) return;
    prefillAppliedRef.current = true;

    if (Array.isArray(prefill.items) && prefill.items.length) {
      form.setFieldsValue({ items: prefill.items.map((item) => ({ ...DEFAULT_ITEM, ...item })) });
    }
    if (prefill.projectId) {
      form.setFieldsValue({ projectId: prefill.projectId });
    }
    if (prefill.orderReference) {
      form.setFieldsValue({ orderReference: prefill.orderReference });
    }
    if (prefill.clientId) {
      // If the project's client isn't in the loaded list (e.g. a different
      // company scope), fetch it by id so its name/details still fill the
      // invoice instead of showing "Unnamed".
      const known = clients.find((c) => getEntityId(c) === prefill.clientId);
      if (known) {
        customer.applyClient(known);
      } else {
        apiClient.get(`/clients/${prefill.clientId}`)
          .then(({ data }) => { if (data) customer.applyClient(data); })
          .catch(() => {});
      }
    }
    // Customer handed over as plain details (an offer turned into an invoice):
    // the same block fields, so nothing is retyped.
    if (prefill.customer) {
      form.setFieldsValue(Object.fromEntries(
        Object.entries(prefill.customer).filter(([, value]) => value !== undefined && value !== ''),
      ));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, clients, catalogsLoaded, invoiceToEdit]);

  const applyArticleToRow = (rowIndex, articleNumber) => {
    if (!articleNumber) {
      return;
    }

    const article = filteredArticles.find((item) => (
      String(item.articleNumber || '') === String(articleNumber)
      || getEntityId(item) === articleNumber
    ));
    if (!article) {
      return;
    }

    const items = [...(form.getFieldValue('items') || [])];
    const current = items[rowIndex] || {};
    // Owner 23.11: picking another article replaces the description with its name.
    // Only a hand-typed text (or an hours draft line) is kept — a description that
    // is just some article's name came from an earlier pick and is swapped.
    const typed = String(current.description || '').trim();
    const isArticleName = filteredArticles.some((a) => String(a.name || '').trim() === typed);
    const hasDescription = typed && !isArticleName;
    const hasPrice = current.price !== undefined && current.price !== null
      && current.price !== '' && Number(current.price) !== 0;
    items[rowIndex] = {
      ...current,
      articleNumber: article.articleNumber || '',
      // Keep an existing description/price (e.g. hours draft) and only fill from
      // the article when the row hasn't been filled yet.
      description: hasDescription ? current.description : (article.name || ''),
      price: hasPrice ? current.price : (article.priceExclMoms ?? 0),
      vatRate: article.momsPercent ?? current.vatRate ?? 25,
      unit: current.unit || 'st',
      quantity: current.quantity ?? 1,
      discount: current.discount ?? 0,
    };

    form.setFieldsValue({ items });
  };

  // Persist the (already validated) form values, then either navigate away or —
  // when the "…and send by email" action was used — keep the form and open the
  // send modal on the just-saved invoice.
  const finalizeInvoice = async (values, { sendAfter = false } = {}) => {
    const companyId = invoiceToEdit?.companyId || values.companyId || user?.companyId;

    if (!companyId) {
      message.error(t('Company is not available for this invoice'));
      return;
    }

    // A customer typed by hand is saved to the register first — as in the
    // offer form — so the invoice carries its new customer number.
    let customerNumber = values.customerNumber;
    if (!customer.findClientByName(values.companyName)) {
      const created = await customer.saveNewClient({
        ...values,
        companyId,
        contactPerson: values.yourReference,
      });
      if (created?.customerNumber) customerNumber = created.customerNumber;
    }

    // Block-only fields are not invoice fields.
    const { clientType: _clientType, orgNumber: _orgNumber, city: _city, ...invoiceValues } = values;

    const payload = {
      ...invoiceValues,
      companyId,
      projectId: values.projectId || null,
      companyName: emptyToUndefined(values.companyName),
      customerNumber: emptyToUndefined(customerNumber),
      vatNumber: emptyToUndefined(values.vatNumber),
      address: emptyToUndefined(values.address),
      postalCode: emptyToUndefined(joinPostalLine(values.postalCode, values.city)),
      representative: emptyToUndefined(values.representative),
      email: emptyToUndefined(values.email),
      phone: emptyToUndefined(values.phone),
      orderReference: emptyToUndefined(values.orderReference),
      ourReference: emptyToUndefined(values.ourReference),
      yourReference: emptyToUndefined(values.yourReference),
      lateInterest: emptyToUndefined(values.lateInterest),
      paymentTerms: emptyToUndefined(values.paymentTerms),
      ...(isNo ? { deliveryPlace: emptyToUndefined(values.deliveryPlace) || '' } : {}),
      reverseVAT: values.reverseVAT ? 'true' : 'false',
      items: (values.items || []).map((item) => ({
        ...DEFAULT_ITEM,
        ...item,
        description: emptyToUndefined(item.description),
        articleNumber: emptyToUndefined(item.articleNumber),
        unit: emptyToUndefined(item.unit) || 'st',
      })),
      subtotal: totals.subtotal,
      vat: totals.vat,
      total: totals.total,
      // Purchase invoices billed on with this invoice (Inköpsfakturor → Fakturera).
      ...(!invoiceToEdit && prefill?.supplierInvoiceIds?.length
        ? { supplierInvoiceIds: prefill.supplierInvoiceIds } : {}),
      // ÄTA billed with this invoice (ÄTA → Skapa faktura).
      ...(!invoiceToEdit && prefill?.ataIds?.length ? { ataIds: prefill.ataIds } : {}),
    };

    try {
      const saved = invoiceToEdit
        ? await updateInvoice(getEntityId(invoiceToEdit), payload)
        : await createInvoice(payload);

      // Remember which article this client's labour/hours was billed under, so
      // the next invoice pre-fills it. Best-effort — never blocks the save.
      try {
        const client = clients.find((c) => getEntityId(c) === selectedClientId);
        const hourRow = (values.items || []).find(
          (it) => isHourRow(it) && emptyToUndefined(it.articleNumber),
        );
        const artNo = hourRow ? String(hourRow.articleNumber).trim() : '';
        if (client && artNo && String(client.labourArticleNumber || '') !== artNo) {
          await apiClient.put(`/clients/${getEntityId(client)}`, { labourArticleNumber: artNo });
        }
      } catch { /* non-critical */ }

      draft.clear();

      if (sendAfter) {
        setSendInvoice(saved);
        setSendModalOpen(true);
        return;
      }

      onClose();
      form.resetFields();
    } catch (err) {
      message.error(formatApiError(err, t('Failed to save invoice')));
    }
  };

  // Plain save path — triggered by the primary button and by Enter (form.submit()).
  const onFinish = (values) => finalizeInvoice(values, { sendAfter: false });

  // Save-and-email path — the secondary "Create & send" button. It isn't the
  // form's submit button, so validate explicitly before saving.
  const handleSaveAndSend = async () => {
    try {
      const values = await form.validateFields();
      await finalizeInvoice(values, { sendAfter: true });
    } catch {
      // validateFields rejects on invalid input; antd highlights the fields.
    }
  };

  // Invoice made from the hours grid: the hours behind it (workers × days) as
  // a PDF to send along — optional, nothing is downloaded unless asked.
  const downloadTimesheet = async () => {
    const { downloadTimesheetPdf } = await import('@/src/features/shifts/timesheetPdf');
    const values = form.getFieldsValue();
    const hoursLine = (values.items || []).find((item) => item?.unit === 'h') || (values.items || [])[0];
    const first = prefill.timesheet.days[0]?.date;
    const last = prefill.timesheet.days[prefill.timesheet.days.length - 1]?.date;
    await downloadTimesheetPdf({
      timesheet: prefill.timesheet,
      title: values.companyName || t('Timesheet'),
      rate: Number(hoursLine?.price) || 0,
      currencyLabel: currency === 'SEK' || currency === 'NOK' ? 'kr' : currency,
      labels: {
        week: lang === 'sv' ? 'v' : lang === 'nb' ? 'u' : 'W',
        totalHours: t('Total hrs'),
        totalAmount: t('Total amount'),
        rate: t('Price per hour'),
      },
      fileBase: `tidsunderlag-${first}-${last}`,
    });
  };

  const primaryLabel = submitLabel || t(invoiceToEdit ? 'Save invoice' : 'Create invoice');
  const sendLabel = t('Create & send');

  return (
    <>
    <Form
      id="invoice-form"
      className="invoice-form"
      form={form}
      layout="vertical"
      onFinish={onFinish}
      onValuesChange={() => draft.save()}
    >
      <div className="invoice-form__grid">
        <Form.Item name="date" label={t('Invoice date')}>
          <DateInput />
        </Form.Item>

        <Form.Item name="dueDate" label={t('Due date')}>
          <DateInput />
        </Form.Item>

        {/* Customer: the block shared with the offer form. The contact person
            is the invoice's own "Er referens" field below. */}
        <DocumentCustomerFields customer={customer} showContact={false} />

        <Form.Item name="projectId" label={t('Project')}>
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder={t('Link to a project (optional)')}
            onChange={handleProjectSelect}
            options={filteredProjects.map((project) => ({
              value: getEntityId(project),
              label: project.name,
            }))}
          />
        </Form.Item>

        <Form.Item name="status" hidden>
          <Select options={STATUS_OPTIONS} />
        </Form.Item>

        <Form.Item name="representative" hidden>
          <Input placeholder="Customer company" />
        </Form.Item>

        <Form.Item name="customerNumber" hidden>
          <Input placeholder="Kundnr" />
        </Form.Item>

        <Form.Item name="vatNumber" hidden>
          <Input placeholder="VAT no." />
        </Form.Item>

        <Form.Item name="deliveryDate" label={t('Delivery date')}>
          <DateInput />
        </Form.Item>

        {isNo ? (
          <Form.Item name="deliveryPlace" label={t('Delivery place')}>
            <Input />
          </Form.Item>
        ) : null}

        <Form.Item name="ourReference" label={t('Our reference')}>
          <Input />
        </Form.Item>

        <Form.Item name="yourReference" label={t('Your reference')}>
          <Input />
        </Form.Item>

        <Form.Item name="orderReference" label={t('Order reference')}>
          <Input />
        </Form.Item>

        <Form.Item name="lateInterest" hidden>
          <Input placeholder="Dröjsmålsränta enligt räntelagen" />
        </Form.Item>

        <Form.Item name="reverseVAT" hidden valuePropName="checked">
          <Switch checkedChildren="On" unCheckedChildren="Off" />
        </Form.Item>
      </div>

      <Divider orientation="left">{t('Invoice rows')}</Divider>

      <InvoiceRows
        articles={filteredArticles}
        watchedItems={watchedItems}
        watchedReverseVAT={watchedReverseVAT}
        onApplyArticle={applyArticleToRow}
        onUnitChange={handleUnitChange}
        vatRateOptions={vatRateOptionsFor(companyCountry)}
      />

      <Form.Item name={['companyFooter', 'name']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'address']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'city']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'phone']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'email']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'website']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'orgNumber']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'vatNumber']} hidden>
        <Input />
      </Form.Item>
      <Form.Item name={['companyFooter', 'vatStatus']} hidden valuePropName="checked">
        <Switch />
      </Form.Item>

      {isRotAvailable(companyCountry)
        && (isPrivateClient || (Boolean(invoiceToEdit) && Boolean(invoiceToEdit.rotEnabled))) ? (
        <>
          <Divider orientation="left">{t('Tax deduction')}</Divider>
          <div className="invoice-form__rot">
            <Form.Item name="rotEnabled" label={t('Apply tax deduction')} valuePropName="checked">
              <Switch />
            </Form.Item>
            {watchedRotEnabled ? (
              <div className="invoice-form__grid">
                <Form.Item name="deductionType" label={t('Type')} initialValue="rot">
                  <Select
                    options={Object.entries(DEDUCTION_TYPES).map(([value, d]) => ({ value, label: t(d.label) }))}
                  />
                </Form.Item>
                <Form.Item name="rotPersonalNumber" label={t('Personnummer (buyer)')}>
                  <Input placeholder={t('YYYYMMDD-XXXX')} />
                </Form.Item>
                {watchedDeductionType !== 'rut' ? (
                  <Form.Item name="rotProperty" label={t('Fastighetsbeteckning / BRF')}>
                    <Input placeholder={t('Kommun Gård 1:23 · or BRF org.nr + lgh no.')} />
                  </Form.Item>
                ) : null}
                <Form.Item name="rotLaborAmount" label={t('Labour amount incl. VAT (SEK)')}>
                  <AmountInput min={0} precision={2} />
                </Form.Item>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      <div className="invoice-form__totals">
        <Space size="large" wrap className="invoice-form__totals-content">
          <strong>{t('Excl. VAT')}: {fmt(totals.subtotal)}</strong>
          <strong>{t('VAT')}: {fmt(totals.vat)}</strong>
          <strong>{t('Total')}: {fmt(totals.total)}</strong>
          {settlement.rotDeduction ? <strong>{t(deduction.short)}: {fmt(-settlement.rotDeduction)}</strong> : null}
          {settlement.rounding ? <strong>{t('Rounding')}: {fmt(settlement.rounding)}</strong> : null}
          {(settlement.rotDeduction || settlement.rounding)
            ? <strong>{t('Att betala')}: {fmt(settlement.roundedTotal)}</strong>
            : null}
        </Space>
        <Space className="invoice-form__actions">
          {prefill?.timesheet?.rows?.length ? (
            <Button size="large" icon={<DownloadOutlined />} onClick={downloadTimesheet}>
              {t('Timesheet')}
            </Button>
          ) : null}
          <Button
            size="large"
            icon={<MailOutlined />}
            onClick={handleSaveAndSend}
          >
            {sendLabel}
          </Button>
          <Button
            type="primary"
            size="large"
            className="invoice-form__save"
            onClick={() => form.submit()}
          >
            {primaryLabel}
          </Button>
        </Space>
      </div>
    </Form>

    <SendInvoiceModal
      invoice={sendInvoice}
      open={sendModalOpen}
      onClose={() => { setSendModalOpen(false); onClose(); form.resetFields(); }}
      onSent={() => { setSendModalOpen(false); onClose(); form.resetFields(); }}
    />
    </>
  );
}
