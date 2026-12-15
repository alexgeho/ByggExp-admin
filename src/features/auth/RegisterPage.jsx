import { useEffect, useState } from 'react';
import { App, Form, Input, Button } from 'antd';
import { MailOutlined } from '@ant-design/icons';
import {
  getRedirectPathForUser,
  registerCompanyWithCredentials,
  useAuthStore,
} from '@/src/store/authStore';
import { useNavigate, Link } from '@/src/shared/routing/routerCompat';
import { useT } from '@/src/i18n/LanguageProvider';
import { readSignupSource } from '@/src/shared/signupSource';
import logoDark from '@/src/assets/byggexp-logo-dark.svg';
import { resolveSvgSrc } from '@/src/utils/assets';

// Trial terms under the heading (owner 01.12, site audit 30.11): the visitor
// came from "Prova gratis i 14 dagar" — say what they get, no card, the price after.
const TRIAL_TERMS = [
  'All features included.',
  'No card needed.',
  'After 14 days you choose a plan, from 290 SEK/month, or cancel at no cost.',
];

// Plans a visitor may pick on the website (?plan=…). Absent = full trial.
const SIGNUP_PLANS = ['egenkontroll'];

// Self-serve sign-up. Step 1 here: company + name + email. The backend emails a
// confirmation link; the person chooses a password on that page and the
// company is created (14-day trial, or the picked plan). Superadmin can still
// create companies manually in /admin/companies.
export default function RegisterPage() {
  const { message } = App.useApp();
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const navigate = useNavigate();
  // Read on the client (no useSearchParams → no Suspense needed for prerender).
  const [plan, setPlan] = useState(undefined);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('plan');
    if (SIGNUP_PLANS.includes(p)) setPlan(p);
  }, []);
  const user = useAuthStore((state) => state.user);
  const hasHydrated = useAuthStore((state) => state.hasHydrated);

  useEffect(() => {
    if (hasHydrated && user) {
      navigate(getRedirectPathForUser(user), { replace: true });
    }
  }, [hasHydrated, navigate, user]);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      const data = await registerCompanyWithCredentials({
        companyName: values.companyName?.trim() || undefined,
        userName: values.userName?.trim() || undefined,
        email: values.email,
        plan,
        source: readSignupSource(),
      });
      setSentTo(data.email || values.email);
    } catch (err) {
      message.error(err.message || t('Registration failed'));
    } finally {
      setLoading(false);
    }
  };

  if (sentTo) {
    // Equal spacing between the three lines of this short confirmation.
    return (
      <div className="auth-page">
        <div className="login-card">
          <p className="login-card-welcome" style={{ margin: '0 0 12px' }}><MailOutlined /> {t('Check your inbox')}</p>
          <h1 className="login-card-heading" style={{ margin: '0 0 12px' }}>{t('Confirm your email')}</h1>
          <p style={{ margin: 0, color: '#475569' }}>
            {t('We sent a link to')} <strong>{sentTo}</strong>.{' '}
            {t('Open it and choose a password — then you can start right away.')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="login-card">
        <div className="login-card-header">
          <img src={resolveSvgSrc(logoDark)} alt="ByggExp" width={136} height={17} className="register-logo" />
          {plan === 'egenkontroll' ? (
            <>
              <p className="login-card-welcome">{t('ByggExp Egenkontroll')}</p>
              <h1 className="login-card-heading">{t('Egenkontroll that fills itself in')}</h1>
              <p style={{ margin: '12px 0 0', color: '#475569' }}>
                {t('After confirming your email and choosing a password, work on the web or in the app (iPhone and Android).')}
              </p>
            </>
          ) : (
            <>
              <h1 className="login-card-heading">{t('Try ByggExp free for 14 days')}</h1>
              <ul className="register-terms">
                {TRIAL_TERMS.map((line) => (
                  <li key={line}>{t(line)}</li>
                ))}
              </ul>
            </>
          )}
        </div>

        <Form className="auth-form" onFinish={onFinish} layout="vertical" requiredMark={false}>
          {/* Only the e-mail is required (owner 04.12); empty names are made
              from the e-mail by the backend. */}
          <Form.Item name="companyName" label={`${t('Company name')} (${t('optional')})`}>
            <Input placeholder="Bygg AB" />
          </Form.Item>

          <Form.Item name="userName" label={`${t('Your name')} (${t('optional')})`}>
            <Input placeholder={t('First and last name')} />
          </Form.Item>

          <Form.Item
            name="email"
            label={t('Work email')}
            rules={[
              { required: true, message: t('Please enter your email') },
              { type: 'email', message: t('Please enter a valid email') },
            ]}
          >
            <Input
              type="email"
              inputMode="email"
              placeholder="namn@foretag.se"
              autoComplete="email"
            />
          </Form.Item>

          <Form.Item className="auth-form-submit">
            <Button type="primary" htmlType="submit" loading={loading} block className="auth-form-button">
              {plan === 'egenkontroll' ? t('Start free') : t('Start 14 days free')}
            </Button>
          </Form.Item>
        </Form>

        <p className="auth-form-footer">
          {t('Already have an account?')}{' '}
          <Link to="/login" className="auth-form-footer-link">
            {t('Log in')} →
          </Link>
        </p>
      </div>
    </div>
  );
}
