'use client';

import { useEffect, useRef, useState } from 'react';
import { Form, Switch, message } from 'antd';
import { BankOutlined, EditOutlined, GlobalOutlined } from '@ant-design/icons';
import { Button, Field, Input, Select } from '@/src/ui-kit';
import {
  COUNTRY_OPTIONS, CURRENCY_OPTIONS, DEFAULT_COUNTRY, DEFAULT_CURRENCY,
  defaultCurrencyForCountry, isValidOrgNumber, isValidKontonummer, KID_MODE_OPTIONS,
} from '@/src/config/markets';
import apiClient from '@/src/api/apiClient';
import { useAuthStore } from '@/src/store/authStore';
import { useCompanyStore } from '@/src/store/companyStore';
import { useUserStore } from '@/src/store/userStore';
import { getEntityId } from '@/src/utils/entityId';
import { formatApiError } from '@/src/utils/formError';
import { emitOnboardingChange } from '@/src/features/onboarding/onboardingStorage';
import { useT } from '@/src/i18n/LanguageProvider';

// One row of the company card: a 96px preview, a hint and an upload button.
// Used for the logo and for the signature (19.11) — same look for both.
function CompanyImageUpload({ src, alt, hint, placeholder, buttonLabel, uploading, onSelect }) {
  const t = useT();
  const inputRef = useRef(null);
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 20 }}>
      <div
        style={{
          width: 96,
          height: 96,
          flex: '0 0 auto',
          borderRadius: 12,
          border: '1px solid var(--border, #e2e8f0)',
          background: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {src ? (
          <img src={src} alt={alt} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : placeholder}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span style={{ fontSize: 13, color: 'var(--muted, #64748b)' }}>{hint}</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          style={{ display: 'none' }}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onSelect(file);
          }}
        />
        <Button variant="secondary" disabled={uploading} onClick={() => inputRef.current?.click()}>
          {uploading ? t('Uploading…') : buttonLabel}
        </Button>
      </div>
    </div>
  );
}

// The company "sender information" form (logo + details), extracted from
// ProfilePage so it can be reused standalone — e.g. as a focused modal step in
// the onboarding wizard, without dragging in the profile's personal-details and
// reminders sections. `showSubmitButton` renders the form's own Save button
// (profile page); leave it off when an AdminModal footer submits via `formId`.
export default function CompanyDetailsForm({
  onClose,
  showSubmitButton = true,
  formId = 'company-details-form',
}) {
  const t = useT();
  const user = useAuthStore((state) => state.user);
  const updateUserInSession = useAuthStore((state) => state.updateUserInSession);
  const isCompanyAdmin = useAuthStore((state) => state.isCompanyAdmin());
  const isSuperAdmin = useAuthStore((state) => state.isSuperAdmin());
  const updateUser = useUserStore((state) => state.update);
  const [companyForm] = Form.useForm();
  const {
    currentCompany, fetchMy, create: createCompany, update: updateCompany, uploadLogo, uploadSignature,
  } = useCompanyStore();

  const hasCompany = Boolean(user?.companyId);
  const canManageCompany = isCompanyAdmin || isSuperAdmin;

  // Which company id the form fields were last seeded from. We only seed once
  // per company so later `currentCompany` updates (e.g. a logo upload writing
  // back the saved doc) can't wipe the user's unsaved edits.
  const seededCompanyRef = useRef(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoSrc = currentCompany?.logoUrl
    ? new URL(currentCompany.logoUrl, apiClient.defaults.baseURL).toString()
    : null;
  const [uploadingSignature, setUploadingSignature] = useState(false);
  const signatureSrc = currentCompany?.signatureUrl
    ? new URL(currentCompany.signatureUrl, apiClient.defaults.baseURL).toString()
    : null;

  useEffect(() => {
    if (user?.companyId) fetchMy();
  }, [user, fetchMy]);

  useEffect(() => {
    if (!currentCompany) return;
    // Only seed the form once per company. Re-seeding on every currentCompany
    // change would overwrite unsaved edits when e.g. a logo upload updates the
    // store with the saved (pre-edit) company doc.
    const companyId = getEntityId(currentCompany);
    if (seededCompanyRef.current === companyId) return;
    seededCompanyRef.current = companyId;
    {
      companyForm.setFieldsValue({
        name: currentCompany.name,
        email: currentCompany.email,
        address: currentCompany.address,
        city: currentCompany.city,
        phone: currentCompany.phone,
        website: currentCompany.website,
        orgNumber: currentCompany.orgNumber,
        vatNumber: currentCompany.vatNumber,
        vatStatus: Boolean(currentCompany.vatStatus),
        bankgiro: currentCompany.bankgiro,
        plusgiro: currentCompany.plusgiro,
        bankAccount: currentCompany.bankAccount,
        kontonummer: currentCompany.kontonummer,
        kidMode: currentCompany.kidMode || 'mod10',
        mvaRegistered: Boolean(currentCompany.mvaRegistered),
        foretaksregisteret: Boolean(currentCompany.foretaksregisteret),
        country: currentCompany.country || DEFAULT_COUNTRY,
        currency: currentCompany.currency || DEFAULT_CURRENCY,
      });
    }
  }, [currentCompany, companyForm]);

  const companyCountry = Form.useWatch('country', companyForm) || DEFAULT_COUNTRY;
  // Norway: kontonummer + KID + MVA/Foretaksregisteret instead of the Swedish
  // Bankgiro / Plusgiro / F-skatt / Momsreg.nr fields.
  const isNo = companyCountry === 'NO';
  const handleCompanyCountryChange = (value) => {
    companyForm.setFieldValue('currency', defaultCurrencyForCountry(value));
  };

  const handleLogoSelect = async (file) => {
    setUploadingLogo(true);
    try {
      await uploadLogo(user.companyId, file);
      message.success(t('Logo updated'));
    } catch (err) {
      message.error(formatApiError(err, t('Failed to upload logo')));
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSignatureSelect = async (file) => {
    setUploadingSignature(true);
    try {
      await uploadSignature(user.companyId, file);
      message.success(t('Signature updated'));
    } catch (err) {
      message.error(formatApiError(err, t('Failed to upload signature')));
    } finally {
      setUploadingSignature(false);
    }
  };

  const handleCompanyFinish = async (rawValues) => {
    // vatStatus is a boolean switch in the form but free text on the backend
    // (printed verbatim on invoice/offer PDFs); map it to the Swedish F-skatt label.
    const values = { ...rawValues, vatStatus: rawValues.vatStatus ? 'Godkänd för F-skatt' : '' };
    if (values.kontonummer !== undefined) {
      values.kontonummer = String(values.kontonummer || '').replace(/[\s.]/g, '');
    }
    try {
      if (hasCompany) {
        await updateCompany(user.companyId, values);
        // Nudge the onboarding checklist/wizard to re-pull counts so the
        // "company details" step flips to done without a page reload.
        emitOnboardingChange();
        message.success(t('Company updated'));
        onClose?.();
        return;
      }

      const created = await createCompany(values);
      const companyId = getEntityId(created);
      await updateUser(getEntityId(user), { email: user.email, companyId });
      updateUserInSession({ companyId });
      emitOnboardingChange();
      message.success(t('Company created and linked to your account'));
      onClose?.();
    } catch (err) {
      message.error(formatApiError(err, hasCompany ? t('Failed to update company') : t('Failed to create company')));
    }
  };

  return (
    <>
      {hasCompany && canManageCompany ? (
        <>
          <CompanyImageUpload
            src={logoSrc}
            alt="Company logo"
            hint={t('Logo shown on your invoices & offers. PNG/JPG, up to 5 MB.')}
            placeholder={<BankOutlined style={{ fontSize: 28, color: '#94a3b8' }} />}
            buttonLabel={logoSrc ? t('Change logo') : t('Upload logo')}
            uploading={uploadingLogo}
            onSelect={handleLogoSelect}
          />
          <CompanyImageUpload
            src={signatureSrc}
            alt="Signature"
            hint={t('Signature printed on employment contracts. A scan on white, PNG/JPG, up to 5 MB.')}
            placeholder={<EditOutlined style={{ fontSize: 28, color: '#94a3b8' }} />}
            buttonLabel={signatureSrc ? t('Change signature') : t('Upload signature')}
            uploading={uploadingSignature}
            onSelect={handleSignatureSelect}
          />
        </>
      ) : null}

      <Form
        id={formId}
        className="admin-modal-form profile-page__form"
        form={companyForm}
        layout="vertical"
        onFinish={handleCompanyFinish}
        disabled={!canManageCompany}
      >
        <div className="admin-modal-form__grid">
          <Field
            name="name"
            label={t('Company name')}
          >
            <Input placeholder={t('Company name')} />
          </Field>

          <Field
            name="email"
            label={t('Email')}
            rules={[
              { required: true, message: t('Please enter email') },
              { type: 'email', message: t('Please enter a valid email') },
            ]}
          >
            <Input placeholder={t('Company email')} />
          </Field>

          <div className="admin-modal-form__grid-item--full">
            <Field name="address" label={t('Address')}>
              <Input placeholder={t('Address')} />
            </Field>
          </div>

          <Field name="city" label={t('Postal code / city')}>
            <Input placeholder="116 31 Stockholm" />
          </Field>

          <Field name="phone" label={t('Phone')}>
            <Input placeholder={companyCountry === 'NO' ? '+47...' : '+46...'} />
          </Field>

          <Field name="website" label={t('Website')}>
            <Input prefix={<GlobalOutlined />} placeholder="https://..." />
          </Field>

          <Field name="country" label={t('Home market')}>
            <Select
              options={COUNTRY_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))}
              onChange={handleCompanyCountryChange}
              style={{ width: '100%' }}
            />
          </Field>

          <Field name="currency" label={t('Currency')}>
            <Select options={CURRENCY_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))} style={{ width: '100%' }} />
          </Field>

          <Field
            name="orgNumber"
            label={t('Org no.')}
            rules={[{
              warningOnly: true,
              validator: (_, v) => (isValidOrgNumber(v, companyCountry)
                ? Promise.resolve()
                : Promise.reject(new Error(t('Check the organisation number format')))),
            }]}
          >
            <Input placeholder={t('Org no.')} />
          </Field>

          {isNo ? (
            <>
              <Field
                name="kontonummer"
                label={t('Account number')}
                rules={[{
                  validator: (_, v) => (!v || isValidKontonummer(v)
                    ? Promise.resolve()
                    : Promise.reject(new Error(t('Check the account number')))),
                }]}
              >
                <Input placeholder="1234.56.78903" />
              </Field>

              <Field name="kidMode" label="KID">
                <Select
                  options={KID_MODE_OPTIONS.map((o) => ({ ...o, label: t(o.label) }))}
                  style={{ width: '100%' }}
                />
              </Field>

              <Field name="mvaRegistered" label={t('VAT registered')} valuePropName="checked">
                <Switch />
              </Field>

              <Field name="foretaksregisteret" label="Foretaksregisteret" valuePropName="checked">
                <Switch />
              </Field>
            </>
          ) : (
            <>
              <Field name="vatNumber" label={t('VAT reg no.')}>
                <Input placeholder={t('VAT reg no.')} />
              </Field>

              <Field name="bankgiro" label={t('Bankgiro')}>
                <Input placeholder="123-4567" />
              </Field>

              <Field name="plusgiro" label={t('Plusgiro')}>
                <Input placeholder="12 34 56-7" />
              </Field>

              <Field name="bankAccount" label={t('Bank account')}>
                <Input placeholder="1234 123 456 7" />
              </Field>

              <div className="admin-modal-form__grid-item--full">
                <Field name="vatStatus" label={t('F-skatt')} valuePropName="checked">
                  <Switch />
                </Field>
              </div>
            </>
          )}
        </div>

        {showSubmitButton && canManageCompany ? (
          <Button htmlType="submit">{hasCompany ? t('Save changes') : t('Create company')}</Button>
        ) : null}
      </Form>
    </>
  );
}
